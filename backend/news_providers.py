"""Independent, bounded lookups for public news providers. No persistent search log."""
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, TimeoutError, wait
from dataclasses import dataclass, replace
from threading import Lock
from time import monotonic, sleep

# 容许用户连续换词，等一次较短的访问间隔。长冷却和故障退避不排队。
MAX_WAIT = 1.2


@dataclass(frozen=True)
class Feed:
    rows: list
    at: float
    stale: bool = False


class NewsProvider:
    def __init__(self, name, read, *, interval=1.05, ttl=600, retry=60, stale_ttl=1800, limit=48,
                 shared_activities=False, applicable=None, supplemental=False, work_headlines=False):
        self.name = name
        self.applicable = applicable
        self.supplemental = supplemental
        self.work_headlines = work_headlines
        self._read = read
        self._interval, self._ttl, self._retry = interval, ttl, retry
        self._stale_ttl, self._limit = stale_ttl, limit
        self._shared_activities = shared_activities
        self._lock = Lock()
        self._cache = {}
        self._pending = {}
        self._next = 0.0

    def request_scope(self, scope):
        # 国内媒体只接收片名。共用该次响应，再分别按用户的城市和类型筛选。
        if self.work_headlines and scope.identifier and scope.terms:
            return replace(scope, query=scope.entry["title"], terms=())
        return scope

    def qualify(self, feed, scope):
        if feed and self.work_headlines and scope.identifier and scope.terms:
            return replace(feed, rows=[row for row in feed.rows if scope.contains_terms(row["title"])])
        return feed

    def _key(self, scope, activities):
        return (scope.provider_query, False if self._shared_activities else activities)

    def fallback(self, scope, activities):
        with self._lock:
            feed = self._cache.get(self._key(scope, activities))
            if feed and monotonic() - feed.at < self._stale_ttl:
                return stale(feed)
        return None

    def submit(self, pool, scope, activities, refresh, *, max_wait=MAX_WAIT):
        key = self._key(scope, activities)
        with self._lock:
            now = monotonic()
            for old in [k for k, v in self._cache.items() if now - v.at >= self._stale_ttl]:
                del self._cache[old]
            cached = self._cache.get(key)
            if cached and now - cached.at < (self._interval if refresh else self._ttl):
                return completed(cached)
            if key in self._pending:
                return self._pending[key]
            deadline = now + max_wait
            if (len(self._pending) >= 2 or self._next > deadline or
                    (cached and (self._pending or now < self._next))):
                return completed(stale(cached))
            previous = next(iter(self._pending.values()), None)
            job = pool.submit(self._update, key, scope, activities, previous, deadline)
            self._pending[key] = job
            return job

    def _reserve(self, previous, deadline):
        """同一站的查询按提交顺序开始，等不到可用时间就让出位置。"""
        if previous is not None:
            try:
                previous.result(timeout=max(0, deadline - monotonic()))
            except TimeoutError:
                return False
        # 上次请求完成前可能进入退避，须重新核对。等待期间不占用缓存锁。
        with self._lock:
            earliest = self._next
        if earliest > deadline:
            return False
        delay = earliest - monotonic()
        if delay > 0:
            sleep(delay)
        with self._lock:
            self._next = monotonic() + self._interval
        return True

    def _update(self, key, scope, activities, previous, deadline):
        try:
            if not self._reserve(previous, deadline):
                return None
            rows = self._read(scope, activities)
            if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
                raise ValueError("资讯来源未返回文章列表")
            with self._lock:
                feed = Feed(rows, monotonic())
                self._cache.pop(key, None)
                self._cache[key] = feed
                if len(self._cache) > self._limit:
                    del self._cache[next(iter(self._cache))]
            return feed
        except Exception:
            # 一家媒体出错只影响该来源的下一次请求。
            with self._lock:
                self._next = max(self._next, monotonic() + self._retry)
            return self.fallback(scope, activities)
        finally:
            with self._lock:
                self._pending.pop(key, None)


def completed(value):
    job = Future()
    job.set_result(value)
    return job


def stale(feed):
    return Feed(feed.rows, feed.at, True) if feed else None


class NewsDesk:
    def __init__(self, sources, *, timeout=5, followup=1.1):
        self.sources = sources
        # 每家至多一个在查、一个短等，慢站点不会占走其他站点的查询线程。
        self._pool = ThreadPoolExecutor(max_workers=2 * len(sources), thread_name_prefix="news")
        self.timeout = timeout
        self.followup = followup

    def lookup(self, scope, activities, refresh):
        deadline = monotonic() + self.timeout
        requests = {source: source.request_scope(scope) for source in self.sources
                    if source.applicable is None or source.applicable(scope)}
        jobs = {source: source.submit(self._pool, request, activities, refresh, max_wait=min(MAX_WAIT, self.timeout))
                for source, request in requests.items()}
        primary = {job: source for source, job in jobs.items() if not source.supplemental}
        pending = set(primary)
        while pending:
            done, pending = wait(pending, timeout=max(0, deadline - monotonic()), return_when=FIRST_COMPLETED)
            if not done:
                break
            if any((feed := primary[job].qualify(job.result(), scope)) and feed.rows for job in done):
                # 已有能展示的报道时，其他慢源继续更新缓存，不让读者等满全部超时。
                deadline = min(deadline, monotonic() + self.followup)
                wait(pending, timeout=max(0, deadline - monotonic()))
                deadline = min(deadline, monotonic() + 0.18)
                break
        remaining = max(0, deadline - monotonic())
        done, _ = wait(jobs.values(), timeout=remaining)
        feeds = {}
        for source, job in jobs.items():
            feed = job.result() if job in done else source.fallback(requests[source], activities)
            if feed is not None:
                feeds[source.name] = source.qualify(feed, scope)
        return feeds

    def close(self):
        self._pool.shutdown()
