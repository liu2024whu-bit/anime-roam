"""Join public ticket listings and announcement leads for an explicit lookup."""
from concurrent.futures import ThreadPoolExecutor

from . import activities, crawler, news_search


def search(query):
    query = news_search.validate_query(query)
    with ThreadPoolExecutor(max_workers=2) as pool:
        tickets = pool.submit(activities.search_live, query)
        news = pool.submit(news_search.search, query, activities=True)
        try:
            ticket_result = tickets.result()
        except Exception:
            ticket_result = {"items": [], "status": "unavailable"}
        try:
            result = news_search.with_notices(news.result(), crawler.snapshot()["items"],
                                              crawler.SOURCES, activities=True)
        except Exception:
            result = {"items": [], "error": "公告来源暂未连上"}
    return {"items": ticket_result["items"], "notices": result["items"],
            "sources": {"tickets": ticket_result["status"],
                        "notices": "unavailable" if result.get("error") else "ok"}}
