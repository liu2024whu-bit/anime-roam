"""按需读取 Bangumi 公开动画资料；不访问用户资料、不使用登录或密钥。"""
from concurrent.futures import Future
from datetime import date, datetime, timezone
from hashlib import sha256
from http.client import HTTPException
import json
import os
import re
import time
from threading import BoundedSemaphore, Lock, Thread, get_ident
from unicodedata import normalize
from urllib.parse import urlencode, urlsplit
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from .catalog_bilibili import WEEK_PATH, download_week
from .catalog_heat import SHANGHAI, collection_count, recent_cover, recent_heat
from .catalog_season import CALENDAR_PATH, WeeklyReads, same_broadcast_week, season_week
from .catalog_shelf import featured_shelf as _featured_shelf
from .catalog_index import candidates, combine, local_shelf, matches_title, release_filter, released_in, title_key, title_parts
from .catalog_posters import poster
from .catalog_series import series as _series
from .catalog_tvmaze import STREAMING_URL, download_streaming_day
from .catalog_wikimedia import DEFAULT_DAYS as WIKI_DAYS, recent_reads
from .paths import ROOT
from .public_queries import validate_query

CACHE = ROOT / '.cache' / 'catalog'
GATE = Lock()
LAST_REQUEST = 0.0
FETCH_LOCK = Lock()
PENDING = {}
SEARCH_RESPONSES = {}
SEARCH_RESPONSE_TTL = 120
SEARCH_RESPONSE_LIMIT = 96
REQUEST_SLOTS = BoundedSemaphore(2)
WEEKLY_READS = WeeklyReads()
RETRY_AFTER = 0.0
READ_TIMEOUT = 14
SEARCH_TIMEOUT = 3.5
SEARCH_SCAN_SECONDS = 5
NATIONAL_TITLES = ['罗小黑战记', '时光代理人', '哪吒之魔童降世', '白蛇：缘起', '深海', '雾山五行',
                   '灵笼', '刺客伍六七', '天书奇谭', '大闹天宫', '长安三万里', '大理寺日志', '大鱼海棠', '西游记之大圣归来']
NATIONAL_FILE = ROOT / '.cache' / 'national-shelf.json'
NATIONAL_LOCK = Lock()
NATIONAL_BUSY = False
NATIONAL_ALIASES = {'天书奇谭': ['天书奇譚', '天書奇譚']}
NATIONAL_PREFERRED = {'雾山五行': 305515}  # 2020正篇，不误选2016先导短片。
NATIONAL_SEED = ROOT / 'data' / 'national-shelf.json'
SUBJECT_ALIASES = {975: ('海贼王', '海賊王')}
SEARCH_NAMES = {name: '航海王' for name in SUBJECT_ALIASES[975]}
SEARCH_ORDERS = {'recommended', 'latest', 'heat'}
SEARCH_BATCH = 20
SEARCH_LIMIT = 100
CATALOG_TAGS = {'治愈', '奇幻', '冒险', '日常', '科幻', '运动', '音乐', '玄幻', '仙侠', '武侠', '悬疑', '推理'}
FILM_LABEL = re.compile(r'剧场版|劇場版|动画电影|動畫電影|大电影|大電影')


def cached_json(file):
    try:
        return json.loads(file.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


def cache_entry(file):
    value = cached_json(file)
    return value if isinstance(value, dict) and isinstance(value.get('time'), (int, float)) and isinstance(value.get('fetchedAt'), str) and 'data' in value else None


def write_json(file, value):
    file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_name(f'.{file.name}.{os.getpid()}.{get_ident()}.tmp')
    try:
        temporary.write_text(json.dumps(value, ensure_ascii=False), encoding='utf-8')
        temporary.replace(file)
    finally:
        temporary.unlink(missing_ok=True)


def _download_json(path, body):
    global LAST_REQUEST, RETRY_AFTER
    if path.startswith(STREAMING_URL):
        return download_streaming_day(path)
    if path.startswith(WEEK_PATH):
        return download_week(path)
    search = isinstance(body, dict) and bool(body.get('keyword'))
    timeout = SEARCH_TIMEOUT if search or path == CALENDAR_PATH else READ_TIMEOUT
    if time.monotonic() < RETRY_AFTER or not REQUEST_SLOTS.acquire(timeout=1.5 if search else timeout):
        raise TimeoutError('资料源暂时繁忙')
    try:
        request = Request('https://api.bgm.tv' + path,
                          data=json.dumps(body).encode() if body is not None else None,
                          headers={'User-Agent': 'AnimeRoam/2.0 (Local WebGIS course project)',
                                   'Accept': 'application/json', 'Content-Type': 'application/json'})
        with GATE:
            if time.monotonic() < RETRY_AFTER:
                raise TimeoutError('稍后重试作品资料源')
            time.sleep(max(0, .9 - (time.monotonic() - LAST_REQUEST)))
            LAST_REQUEST = time.monotonic()
        try:
            with urlopen(request, timeout=timeout) as response:
                if urlsplit(response.url).hostname != 'api.bgm.tv':
                    raise ValueError('资料接口跳转异常')
                raw = response.read(5_000_001)
                if len(raw) > 5_000_000:
                    raise ValueError('资料超过读取限制')
                return json.loads(raw)
        except HTTPError as error:
            if error.code == 429:
                RETRY_AFTER = time.monotonic() + 60
            raise
        except (URLError, TimeoutError, ConnectionError):
            # 连接失败时，后续请求直接走本站资料或缓存，不影响其他平台。
            RETRY_AFTER = time.monotonic() + 15
            raise
    finally:
        REQUEST_SLOTS.release()


def _fresh(cached, ttl, path=None):
    return (cached and 0 <= time.time() - cached['time'] < ttl
            and (path != CALENDAR_PATH or same_broadcast_week(cached['fetchedAt'])))


def _cached_response(key, file):
    if file is not None:
        return cache_entry(file)
    with FETCH_LOCK:
        for expired in [key for key, value in SEARCH_RESPONSES.items() if not _fresh(value, SEARCH_RESPONSE_TTL)]:
            del SEARCH_RESPONSES[expired]
        return SEARCH_RESPONSES.get(key)


def _read_public(key, file, cached, path, body, ttl):
    cached = _cached_response(key, file) or cached
    if _fresh(cached, ttl, path):
        return cached['data'], cached['fetchedAt'], False
    try:
        data = _download_json(path, body)
    except (OSError, ValueError, HTTPException):
        if cached:
            return cached['data'], cached['fetchedAt'], True
        raise ValueError('暂时无法连接作品资料源，请稍后重试。') from None
    stamp = datetime.now(timezone.utc).isoformat()
    entry = {'time': time.time(), 'fetchedAt': stamp, 'data': data}
    if file is None:
        with FETCH_LOCK:
            SEARCH_RESPONSES.pop(key, None)
            SEARCH_RESPONSES[key] = entry
            if len(SEARCH_RESPONSES) > SEARCH_RESPONSE_LIMIT:
                del SEARCH_RESPONSES[next(iter(SEARCH_RESPONSES))]
    else:
        try:
            write_json(file, entry)
        except OSError:
            # A read-only cache must not discard a successful upstream response.
            pass
    return data, stamp, False


def public_json(path, body=None, ttl=21600):
    identity = path + json.dumps(body, sort_keys=True, ensure_ascii=False)
    key = sha256(identity.encode()).hexdigest()
    search = isinstance(body, dict) and bool(body.get('keyword'))
    file = None if search else CACHE / (key + '.json')
    ttl = min(ttl, SEARCH_RESPONSE_TTL) if search else ttl
    cached = _cached_response(key, file)
    if _fresh(cached, ttl, path):
        return cached['data'], cached['fetchedAt'], False
    with FETCH_LOCK:
        pending = PENDING.get(key)
        owner = pending is None
        if owner:
            pending = PENDING[key] = Future()
    if not owner:
        try:
            return pending.result(timeout=SEARCH_TIMEOUT + 3 if search else READ_TIMEOUT + 2)
        except TimeoutError:
            if cached:
                return cached['data'], cached['fetchedAt'], True
            raise ValueError('资料正在更新，请稍后重试。') from None
    try:
        result = _read_public(key, file, cached, path, body, ttl)
        pending.set_result(result)
        return result
    except Exception as error:
        pending.set_exception(error)
        raise
    finally:
        with FETCH_LOCK:
            del PENDING[key]


def image_url(images, sizes=('large', 'common', 'medium')):
    if not isinstance(images, dict):
        return ''
    for size in sizes:
        value = images.get(size)
        if not isinstance(value, str):
            continue
        try:
            url = urlsplit(value)
        except ValueError:
            continue
        if url.scheme in {'http', 'https'} and url.hostname == 'lain.bgm.tv' and not (url.username or url.password):
            return url._replace(scheme='https').geturl()
    return ''


def item(subject):
    images = subject.get('images')
    year = str(subject.get('date') or subject.get('air_date') or '')[:4]
    if not re.fullmatch(r'\d{4}', year):
        year = ''
        for fact in subject.get('infobox', []):
            if fact.get('key') in {'上映年度', '上映日期', '放送开始', '首播时间'} and isinstance(fact.get('value'), str):
                match = re.search(r'\b(19\d{2}|20\d{2})', fact['value'])
                if match:
                    year = match.group(1)
                    break
    return {'id': subject['id'], 'title': subject.get('name_cn') or subject.get('name', ''),
            'original': subject.get('name', ''), 'image': image_url(images),
            'thumbnail': image_url(images, ('common',)),
            'summary': subject.get('summary', '')[:8000], 'date': subject.get('date') or subject.get('air_date') or '',
            'episodes': subject.get('eps') or subject.get('total_episodes') or '',
            'year': year, 'format': subject.get('platform') or '',
            'score': (subject.get('rating') or {}).get('score'), 'rank': (subject.get('rating') or {}).get('rank') or subject.get('rank'),
            'collected': collection_count(subject), 'aliases': SUBJECT_ALIASES.get(subject['id'], ()),
            'tags': [t['name'] for t in subject.get('tags', [])[:8]], 'url': f"https://bgm.tv/subject/{subject['id']}"}


def search_key(value):
    return ''.join(char for char in normalize('NFKC', value).casefold() if char.isalnum())


def _public_names(row):
    return [title_key(name) for name in (row['title'], row.get('original'), row.get('shelfTitle'), *(row.get('aliases') or ()))
            if isinstance(name, str) and name.strip()]


def rank_matches(rows, keyword):
    term = search_key(keyword)
    if not term:
        return rows

    def rank(row):
        names = [search_key(row.get(field) or '') for field in ('title', 'original')]
        if term in names:
            relevance = 0
        elif any(name.startswith(term) for name in names):
            relevance = 1
        elif any(term in name for name in names):
            relevance = 2
        else:
            relevance = 3
        return relevance, -(row.get('collected') or 0) if relevance < 3 else 0

    return sorted(rows, key=rank)


def search_order(rows, keyword, order, today):
    keyword, year_filter = release_filter(keyword)
    if year_filter:
        rows = [row for row in rows if released_in(row, year_filter)]
    term = title_key(keyword)
    if not term:
        return list(rows), False
    parts = title_parts(keyword)

    def relevance(row):
        names = _public_names(row)
        if term in names:
            return 0
        weak = False
        for name in names:
            # A subtitle can be separated from the series name by an edition label.
            if matches_title(FILM_LABEL.sub('', name), term, prefix=True) or (parts and all(part in name for part in parts)):
                return 1
            weak = weak or matches_title(name, term)
        return 2 if weak else 3

    def premiere(row):
        try:
            day = date.fromisoformat(row.get('date'))
        except (TypeError, ValueError):
            year = str(row.get("year") or "")
            if re.fullmatch("[12][0-9]{3}", year):
                ordinal = date(int(year), 1, 1).toordinal()
                return (0, -ordinal) if int(year) <= today.year else (1, ordinal)
            return (2, 0)
        return (0, -day.toordinal()) if day <= today else (1, day.toordinal())

    scored = [(relevance(row), row) for row in rows]
    matched = [entry for entry in scored if entry[0] < 2] or [entry for entry in scored if entry[0] == 2]
    selected = matched or scored
    if order == 'latest':
        selected.sort(key=lambda entry: (premiere(entry[1]), entry[0], -(entry[1].get('collected') or 0)))
    elif order == 'heat':
        selected.sort(key=lambda entry: (-(entry[1].get('collected') or 0), entry[0], premiere(entry[1])))
    elif matched:
        def recommended(entry):
            rank, row = entry
            spinoff = bool(re.search(r'动态漫|Q版|小剧场', row['title'])) and not re.search(r'动态漫|q版|小剧场', term)
            return rank, spinoff, premiere(row), -(row.get('collected') or 0)
        selected.sort(key=recommended)
    return [row for _, row in selected], bool(scored and not matched)


def _matching_works(rows, keyword):
    term = title_key(keyword)
    named = [(row, _public_names(row)) for row in rows]
    exact = [(row, names) for row, names in named if term in names]
    if len(exact) != 1:
        return []
    match, names = exact[0]
    stems = [FILM_LABEL.sub('', name) for name in names]
    fields = ('id', 'title', 'original', 'aliases', 'date', 'year', 'format', 'tags')

    def related(name):
        clean = FILM_LABEL.sub('', name)
        return any(min(len(stem), len(clean)) >= 4 and (clean.startswith(stem) or stem.startswith(clean))
                   for stem in stems)

    return [{key: row[key] for key in fields if key in row}
            for row, names in named if row is match or any(related(name) for name in names)]


def ordered_search(body, page, order):
    subject_name, year_filter = release_filter(body["keyword"])
    request_body = {**body, "keyword": subject_name} if year_filter else body
    rows = {}
    excluded = set()
    count = 0
    stale = incomplete = False
    stamp = ''
    started = time.monotonic()
    for offset in range(0, SEARCH_LIMIT, SEARCH_BATCH):
        if offset and time.monotonic() - started >= SEARCH_SCAN_SECONDS:
            incomplete = True
            break
        try:
            data, fetched, old = public_json('/v0/search/subjects?' + urlencode({'limit': SEARCH_BATCH, 'offset': offset}), request_body)
            if not isinstance(data, dict) or not isinstance(data.get('data'), list) or type(data.get('total')) is not int:
                raise ValueError('作品搜索结果格式异常')
        except ValueError:
            if not stamp:
                raise
            incomplete = True
            break
        stamp = min(stamp, fetched) if stamp else fetched
        stale |= old
        count = data['total']
        subjects = data['data']
        for subject in subjects:
            if not isinstance(subject, dict):
                continue
            identifier = subject.get('id')
            if type(identifier) is not int or not 0 < identifier < 10**9:
                continue
            if subject.get('nsfw') or subject.get('type', 2) != 2:
                excluded.add(identifier)
                rows.pop(identifier, None)
            elif identifier not in rows and identifier not in excluded:
                rows[identifier] = item(subject)
        if offset + len(subjects) >= count:
            break
        if len(subjects) < SEARCH_BATCH:
            incomplete = True
            break
    # 两个来源先按版本合并，再排序、分页，避免翻页时额外插入同一部作品。
    additions = set()
    shelf = local_shelf()
    for row in candidates(shelf['items'] if shelf else (), body['keyword'], body['filter'].get('tag', ())):
        identifier = row['id']
        if identifier in excluded:
            continue
        if identifier in rows:
            rows[identifier] = combine(row, rows[identifier])
        else:
            additions.add(identifier)
            rows[identifier] = row
    items, approximate = search_order(rows.values(), body['keyword'], order, datetime.now(SHANGHAI).date())
    total = len(items)
    page = min(page, max(1, (total + 11) // 12))
    return {'items': items[(page-1)*12:page*12], 'total': total, 'page': page, 'more': page*12 < total,
            'fetchedAt': stamp, 'stale': stale, 'source': 'Bangumi 公开资料',
            'approximate': approximate, 'scanLimit': SEARCH_LIMIT if count > SEARCH_LIMIT else None,
            'incomplete': incomplete, 'indexed': sum(row['id'] in additions for row in items),
            'matchingWorks': [] if incomplete else _matching_works(items, body['keyword'])}


def _local_search(keyword, page, order, tags):
    if not search_key(keyword):
        return None
    shelf = local_shelf()
    if not shelf:
        return None
    rows = candidates(shelf['items'], keyword, tags)
    items, approximate = search_order(rows, keyword, order, datetime.now(SHANGHAI).date())
    if not items or approximate:
        return None
    total = len(items)
    page = min(page, (total + 11) // 12)
    return {'items': items[(page - 1) * 12:page * 12], 'total': total, 'page': page, 'more': page * 12 < total,
            'fetchedAt': shelf['fetchedAt'], 'source': '站内收录', 'incomplete': True, 'localFallback': True}


def query(params):
    mode = params.get('mode', ['season'])[0]
    if mode == 'poster':
        return poster(params.get('id', [''])[0])
    if mode == 'heat':
        source = params.get('source', ['bangumi'])[0]
        if source == 'tvmaze':
            from .catalog_tvmaze import selected_scores
            return selected_scores(
                days=int(params.get('days', ['0'])[0]),
                region=params.get('region', ['cn'])[0],
                board=params.get('board', ['score'])[0], refresh=params.get('refresh') == ['1'],
            )
        if source == 'wikimedia':
            return recent_reads(
                days=int(params.get('days', [str(WIKI_DAYS)])[0]),
                region=params.get('region', ['cn'])[0],
                board=params.get('board', ['heat'])[0], refresh=params.get('refresh') == ['1'],
            )
        if source != 'bangumi':
            raise ValueError('没有这个榜单来源')
        if params.get('view') == ['cover']:
            return recent_cover(public_json, lambda images: image_url(images, ('large',)))
        days = int(params.get('days', ['90'])[0])
        return recent_heat(
            public_json, days=days, region=params.get('region', ['all'])[0],
            board=params.get('board', ['heat'])[0], refresh=params.get('refresh') == ['1'],
            thumbnail_url=lambda images: image_url(images, ('common', 'medium')),
        )
    page = max(1, int(params.get('page', ['1'])[0]))
    # 片名检索在合并后按实际结果数限制页码。其它栏目直接把页码发给上游。
    if mode != 'search' or not params.get('q', [''])[0].strip():
        page = min(30, page)
    if mode == 'featured':
        shelf = featured_shelf()
        rows = shelf['items']
        view = params.get('view', ['page'])[0]
        compact = view == 'all' and params.get('fields') == ['cards']
        if view == 'home' or compact:
            groups = shelf.get('homeCollections', [])
            selected = {identifier for group in groups for identifier in group['ids']}
            cards = rows if compact else [row for row in rows if row['id'] in selected] or rows[:4]
            fields = ('id', 'title', 'original', 'image', 'thumbnail', 'date', 'year', 'format', 'score', 'episodes')
            if compact:
                fields += ('tags',)
            return {'items': [{key: row[key] for key in fields if key in row} for row in cards],
                    'homeCollections': groups, 'source': shelf.get('source'), 'stale': shelf['stale'],
                    'fetchedAt': shelf.get('fetchedAt')}
        if view == 'all':
            return {**shelf, 'total': len(rows), 'page': 1, 'more': False}
        return {**shelf, 'items': rows[(page-1)*12:page*12], 'total': len(rows),
                'page': page, 'more': page*12 < len(rows)}
    if mode == 'national':
        shelf = national_shelf()
        return {**shelf, 'items': shelf['items'][(page-1)*12:page*12], 'total': len(shelf['items']),
                'page': page, 'more': page*12 < len(shelf['items'])}
    if mode == 'season':
        return season_week(public_json, item, title_key, refresh=params.get('refresh') == ['1'], queue=WEEKLY_READS)
    raw_keyword = params.get('q', [''])[0].strip()
    keyword = validate_query(raw_keyword, catalog=True) if raw_keyword else ''
    if mode not in {'search', 'popular', 'curated'}:
        raise ValueError('栏目不存在')
    filters = {'type': [2], 'nsfw': False}
    if mode == 'curated':
        filters['rating_count'] = ['>=500']
    tag = params.get('tag', [''])[0]
    if tag in CATALOG_TAGS:
        filters['tag'] = [tag]
    search_name = SEARCH_NAMES.get(keyword, keyword)
    body = {'keyword': search_name, 'sort': 'match' if keyword else 'heat' if mode == 'popular' else 'score', 'filter': filters}
    order = params.get('sort', [''])[0]
    try:
        if mode == 'search' and search_name:
            if params.get('scope') == ['local']:
                return _local_search(search_name, page, order, filters.get('tag', ())) or {
                    'items': [], 'page': 1, 'more': False, 'total': 0, 'localFallback': True, 'incomplete': True}
            return ordered_search(body, page, order if order in SEARCH_ORDERS else 'recommended')
        data, stamp, stale = public_json('/v0/search/subjects?' + urlencode({'limit': 12, 'offset': (page-1)*12}), body)
    except ValueError:
        if mode == 'search' and search_name:
            fallback = _local_search(search_name, page, order or 'recommended', filters.get('tag', ()))
            if fallback:
                return fallback
        raise
    rows = [item(s) for s in data.get('data', []) if not s.get('nsfw')]
    return {'items': rank_matches(rows, search_name) if keyword else rows, 'total': data.get('total', 0),
            'page': page, 'more': page*12 < data.get('total', 0), 'fetchedAt': stamp, 'stale': stale, 'source': 'Bangumi 公开资料'}


def detail(identifier, cast=False):
    if not re.fullmatch(r'\d{1,9}', str(identifier)):
        raise ValueError('作品编号无效')
    path = '/v0/subjects/' + str(identifier)
    if cast:
        data, stamp, stale = public_json(path + '/characters', ttl=86400)
        return {'characters': [{'id': c['id'], 'name': c['name'], 'image': image_url(c.get('images')), 'role': c.get('relation', '')}
                               for c in data[:30]], 'fetchedAt': stamp, 'stale': stale, 'source': 'Bangumi 公开资料'}
    try:
        data, stamp, stale = public_json(path, ttl=86400)
    except ValueError:
        shelf = local_shelf()
        if not shelf:
            raise
        subject_id = int(identifier)
        local = next((row for row in shelf['items'] if row['id'] == subject_id), None)
        if local is None:
            raise
        return {'item': {'facts': [], **local}, 'fetchedAt': local.get('metadataFetchedAt') or shelf['fetchedAt'], 'stale': True,
                'source': '站内收录', 'incomplete': True, 'localFallback': True}
    if data.get('nsfw'):
        raise ValueError('此条目暂不收录')
    result = item(data)
    result['facts'] = [{'name': f['key'], 'value': f['value']} for f in data.get('infobox', [])
                       if f['key'] in {'中文名', '话数', '放送开始', '上映年度', '片长', '导演', '原作', '动画制作', '官方网站'} and isinstance(f.get('value'), str)]
    return {'item': result, 'fetchedAt': stamp, 'stale': stale, 'source': 'Bangumi 公开资料'}


def _cached_subject(identifier):
    path = '/v0/subjects/' + str(identifier)
    file = CACHE / (sha256((path + 'null').encode()).hexdigest() + '.json')
    cached = cache_entry(file)
    if not cached:
        return None
    return cached['data'], cached['fetchedAt'], time.time() - cached['time'] >= 86400


def series(identifier):
    return _series(identifier, reader=public_json, peek=_cached_subject, normalize=item,
                   writer=write_json, cache_root=CACHE, read_cache=cached_json)


def featured_shelf():
    return _featured_shelf(public_json, item, write_json)


def refresh_national():
    global NATIONAL_BUSY
    with NATIONAL_LOCK:
        if NATIONAL_BUSY:
            return
        NATIONAL_BUSY = True
    try:
        previous = {}
        try:
            previous = {i.get('shelfTitle', i['title']): i for i in json.loads(NATIONAL_FILE.read_text(encoding='utf-8'))['items']}
        except (OSError, ValueError, KeyError):
            pass
        items = []
        norm = lambda text: re.sub(r'[^\w\u4e00-\u9fff]', '', text).lower()
        for title in NATIONAL_TITLES:
            try:
                if title in NATIONAL_PREFERRED:
                    selected = detail(str(NATIONAL_PREFERRED[title]))['item']
                else:
                    data = query({'mode': ['search'], 'q': [title]})
                    options = data['items']
                    accepted = {norm(t) for t in [title, *NATIONAL_ALIASES.get(title, [])]}
                    exact = next((i for i in options if norm(i['title']) in accepted or norm(i.get('original', '')) in accepted), None)
                    selected = exact or next((i for i in options if norm(title) in norm(i['title'])), None)
                if selected:
                    try:
                        selected = detail(str(selected['id']))['item']
                    except ValueError:
                        pass
                    items.append({**selected, 'shelfTitle': title})
                elif title in previous:
                    items.append(previous[title])
            except ValueError:
                if title in previous:
                    items.append(previous[title])
        if items:
            data = {'items': items, 'fetchedAt': datetime.now(timezone.utc).isoformat(), 'source': 'Bangumi 公开资料 · 国漫与电影书架', 'stale': False}
            write_json(NATIONAL_FILE, data)
    finally:
        NATIONAL_BUSY = False


def national_shelf():
    try:
        data = json.loads(NATIONAL_FILE.read_text(encoding='utf-8'))
        if not isinstance(data, dict) or not isinstance(data.get('items'), list) or not data['items']:
            raise ValueError('书架缓存不完整')
        if time.time() - NATIONAL_FILE.stat().st_mtime > 86400 and not NATIONAL_BUSY:
            Thread(target=refresh_national, daemon=True).start()
        return data
    except (OSError, ValueError):
        seed = cached_json(NATIONAL_SEED)
        if isinstance(seed, dict) and seed.get('items'):
            if not NATIONAL_BUSY:
                Thread(target=refresh_national, daemon=True).start()
            return {**seed, 'stale': True, 'seed': True}
        refresh_national()
        return json.loads(NATIONAL_FILE.read_text(encoding='utf-8'))
