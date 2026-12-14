"""Recent animation rankings from Bangumi's documented subject search."""
from datetime import date, datetime, timedelta, timezone


WINDOW_DAYS = 90
WINDOWS = {30, 90, 180}
LIMIT = 24
REGIONAL_LIMIT = 50
RATING_MIN = 20
SHANGHAI = timezone(timedelta(hours=8))
COLLECTION_STATES = ("wish", "collect", "doing", "on_hold", "dropped")
REGIONS = {"all": ("",), "cn": ("中国",), "intl": ("日本", "欧美", "韩国")}
BOARDS = {"heat", "score", "films", "series"}


def collection_count(subject):
    states = subject.get("collection")
    counts = [states.get(key) for key in COLLECTION_STATES] if isinstance(states, dict) else []
    count = sum(counts) if counts and all(type(value) is int and value >= 0 for value in counts) else subject.get("collection_total")
    return count if type(count) is int and count > 0 else None


def heat_row(subject, start, end, *, region="all", board="heat"):
    if (not isinstance(subject, dict) or subject.get("type") != 2 or subject.get("nsfw") is True or
            type(subject.get("id")) is not int or subject["id"] <= 0):
        return None
    try:
        premiered = date.fromisoformat(subject.get("date") or "")
    except (TypeError, ValueError):
        return None
    if not start <= premiered <= end:
        return None
    title = subject.get("name_cn") or subject.get("name")
    if not isinstance(title, str) or not title.strip():
        return None

    tags = subject.get("meta_tags")
    tags = {tag for tag in tags if isinstance(tag, str)} if isinstance(tags, list) else set()
    labels = [label for label in REGIONS[region] if label in tags]
    if region != "all" and (not labels or (region == "intl" and "中国" in tags)):
        return None
    platform = subject.get("platform") or ""
    kind = platform.strip().upper() if isinstance(platform, str) else ""
    if board == "films" and kind not in {"剧场版", "劇場版", "电影", "MOVIE"}:
        return None
    if board == "series" and kind not in {"TV", "WEB"}:
        return None

    heat = collection_count(subject)
    rating = subject.get("rating")
    rating = rating if isinstance(rating, dict) else {}
    score, rating_count = rating.get("score"), rating.get("total")
    score = score if type(score) in (float, int) and 0 < score <= 10 else None
    rating_count = rating_count if type(rating_count) is int and rating_count > 0 else 0
    if board == "score":
        if score is None or rating_count < RATING_MIN:
            return None
    elif heat is None:
        return None
    return {
        "id": subject["id"], "title": title.strip(), "original": subject.get("name") or "",
        "date": premiered.isoformat(), "year": str(premiered.year),
        "format": platform if isinstance(platform, str) else "", "heat": heat,
        "score": score, "ratingCount": rating_count, "regions": labels,
    }


def ranking_key(row, board):
    if board == "score":
        return -row["score"], -row["ratingCount"], row["id"]
    return -row["heat"], row["id"]


def recent_heat(reader, today=None, *, days=WINDOW_DAYS, region="all", board="heat", refresh=False,
                cover_url=None, thumbnail_url=None):
    if days not in WINDOWS:
        raise ValueError("热榜时间范围无效")
    if region not in REGIONS or board not in BOARDS:
        raise ValueError("没有这个榜单")
    end = today or datetime.now(SHANGHAI).date()
    start = end - timedelta(days=days - 1)
    limit = LIMIT if region == "all" and board == "heat" else REGIONAL_LIMIT
    sort = "score" if board == "score" else "heat"
    stamps, missing, covered = [], [], []
    stale = False
    rows = {}
    for label in REGIONS[region]:
        filters = {"type": [2], "nsfw": False, "air_date": [f">={start}", f"<={end}"]}
        tags = [label] if label else []
        if board == "films":
            tags.append("剧场版")
        if tags:
            filters["meta_tags"] = tags
        if board == "score":
            filters["rating_count"] = [f">={RATING_MIN}"]
        try:
            data, stamp, old = reader(
                f"/v0/search/subjects?limit={limit}&offset=0",
                {"keyword": "", "sort": sort, "filter": filters},
                ttl=60 if refresh else 600,
            )
            if not isinstance(data, dict) or not isinstance(data.get("data"), list):
                raise ValueError("榜单源格式不正确")
        except ValueError:
            missing.append(label)
            continue
        covered.append(label)
        if stamp:
            stamps.append(stamp)
        stale = stale or old
        for subject in data["data"]:
            row = heat_row(subject, start, end, region=region, board=board)
            if not row or (label and label not in row["regions"]):
                continue
            if cover_url:
                image = cover_url(subject.get("images"))
                if not image:
                    continue
                row["image"] = image
                tags = subject.get("meta_tags")
                row["domestic"] = isinstance(tags, list) and "中国" in tags
            if thumbnail_url:
                thumbnail = thumbnail_url(subject.get("images"))
                if thumbnail:
                    row["thumbnail"] = thumbnail
            previous = rows.get(row["id"])
            if previous is None or ranking_key(row, board) < ranking_key(previous, board):
                rows[row["id"]] = row
    if not covered:
        raise ValueError("暂时无法读取榜单，可以稍后再试")
    items = sorted(rows.values(), key=lambda row: ranking_key(row, board))[:LIMIT]
    return {
        "items": items, "start": start.isoformat(), "end": end.isoformat(), "days": days,
        "region": region, "board": board, "metric": sort, "source": "Bangumi",
        "fetchedAt": min(stamps, default=""), "stale": stale,
        "coveredRegions": [label for label in covered if label],
        "missingRegions": [label for label in missing if label],
    }


def recent_cover(reader, cover_url, today=None):
    today = today or datetime.now(SHANGHAI).date()
    result = recent_heat(reader, today, cover_url=cover_url)
    if result["stale"] or any(row["domestic"] for row in result["items"]):
        return result
    try:
        domestic = recent_heat(reader, today, region="cn", cover_url=cover_url)
    except ValueError:
        return result
    if not domestic["stale"] and domestic["items"]:
        result["items"].extend(domestic["items"][:1])
        result["fetchedAt"] = min(result["fetchedAt"], domestic["fetchedAt"])
    return result
