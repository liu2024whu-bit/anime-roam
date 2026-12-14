"""Join public ticket listings and announcement leads for an explicit lookup."""
from concurrent.futures import ThreadPoolExecutor, wait

from . import activities, crawler, news_search, venue_schedules

_pool = ThreadPoolExecutor(max_workers=12, thread_name_prefix="activity-lookup")
# Leave time for the browser to draw partial results before its 14 s timeout.
LOOKUP_TIMEOUT = 8


def _notices(feed):
    try:
        return news_search.with_notices(feed, crawler.snapshot()["items"], crawler.SOURCES, activities=True)
    except (AttributeError, KeyError, OSError, TypeError, ValueError):
        # A damaged local record must not erase valid public search results.
        return {**feed, "error": "暂时无法合并本地公告"}


def search(query):
    query = news_search.validate_query(query)
    tickets = _pool.submit(activities.search_live, query)
    news = _pool.submit(news_search.search, query, activities=True)
    venues = _pool.submit(venue_schedules.search, query)
    done, pending = wait((tickets, news, venues), timeout=LOOKUP_TIMEOUT)
    for job in pending:
        job.cancel()

    def available(job, fallback):
        if job not in done or job.cancelled() or job.exception() is not None:
            return fallback
        result = job.result()
        if not isinstance(result, dict) or not isinstance(result.get("items"), list):
            return fallback
        return result

    ticket_result = available(tickets, {"items": [], "status": "unavailable"})
    schedules = available(venues, {"items": [], "status": "unavailable"})
    feed = available(news, {"query": query, "items": [], "error": "公告来源暂未连上"})
    result = _notices(feed)
    return {"items": ticket_result["items"], "notices": result["items"], "schedules": schedules["items"],
            "ticketCheckedAt": ticket_result.get("checkedAt"), "ticketStale": ticket_result.get("stale", False),
            "venueSources": schedules.get("bySource", {}),
            "sources": {"tickets": ticket_result.get("status", "unavailable"),
                        "notices": "unavailable" if result.get("error") or result.get("stale") else "ok",
                        "venues": schedules.get("status", "unavailable")}}
