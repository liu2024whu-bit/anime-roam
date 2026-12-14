"""A fixed, balanced editorial shelf with immediate local data and bounded refresh.

The packaged seed owns selection, order and IDs. Background reads only update
public metadata for those IDs; a failed or partial refresh cannot shrink it.
"""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import json
from threading import Lock, Thread

from .paths import ROOT

FEATURED_SEED = ROOT / "data" / "featured-shelf.json"
FEATURED_FILE = ROOT / ".cache" / "featured-shelf.json"
TTL = 86400
RETRY_SECONDS = 3600
LOCK = Lock()
BUSY = False
NEXT_ATTEMPT = None
PUBLIC_FIELDS = ("title", "original", "image", "thumbnail", "summary", "date", "episodes", "year", "format",
                 "score", "rank", "tags", "metadataFetchedAt", "sourceEpisodeTotal", "metadataStale")


def _now():
    return datetime.now(timezone.utc)


def _stamp(value):
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return stamp.astimezone(timezone.utc) if stamp.tzinfo is not None else None
    except (AttributeError, TypeError, ValueError, OverflowError):
        return None


def _read(path):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def _seed():
    data = _read(FEATURED_SEED)
    rows = data.get("items")
    if not isinstance(rows, list) or not rows or len(rows) > 64 or len(rows) % 2:
        raise ValueError("精选书架本地资料不完整")
    identifiers = [row.get("id") for row in rows if isinstance(row, dict)]
    if len(identifiers) != len(rows) or any(not isinstance(identifier, int) or isinstance(identifier, bool) or identifier <= 0 for identifier in identifiers) or len(set(identifiers)) != len(rows):
        raise ValueError("精选书架本地资料不完整")
    if [row.get("origin") for row in rows] != ["cn", "other"] * (len(rows) // 2):
        raise ValueError("精选书架本地资料不完整")
    return data


def _usable(candidate, reference, now):
    if not isinstance(candidate, dict) or candidate.get("nsfw") is True or candidate.get("id") != reference["id"] or isinstance(candidate.get("id"), bool):
        return False
    stamp = _stamp(candidate.get("metadataFetchedAt"))
    return (stamp is not None and stamp <= now and isinstance(candidate.get("title"), str) and bool(candidate["title"].strip())
            and candidate.get("year") == reference["year"] and candidate.get("format") == reference["format"]
            and candidate.get("url") == reference["url"]
            and candidate.get("metadataSource") == reference["metadataSource"])


def _restore(seed, cached, now):
    available = {}
    for row in cached.get("items", []) if isinstance(cached.get("items"), list) else []:
        if not isinstance(row, dict) or not isinstance(row.get("id"), int) or isinstance(row["id"], bool):
            continue
        previous = available.get(row["id"])
        if previous is None or (_stamp(row.get("metadataFetchedAt")) or datetime.min.replace(tzinfo=timezone.utc)) > (_stamp(previous.get("metadataFetchedAt")) or datetime.min.replace(tzinfo=timezone.utc)):
            available[row["id"]] = row
    rows, restored = [], 0
    for reference in seed["items"]:
        row = deepcopy(reference)
        candidate = available.get(reference["id"])
        if _usable(candidate, reference, now) and _stamp(candidate["metadataFetchedAt"]) >= _stamp(reference["metadataFetchedAt"]):
            row.update({key: deepcopy(candidate[key]) for key in PUBLIC_FIELDS if key in candidate})
            restored += 1
        rows.append(row)
    result = {**deepcopy(seed), "items": rows, "seed": restored != len(rows)}
    result["fetchedAt"] = min(_stamp(row["metadataFetchedAt"]) for row in rows).isoformat()
    result["stale"] = result["seed"] or any(row.get("metadataStale") or (now - _stamp(row["metadataFetchedAt"])).total_seconds() >= TTL for row in rows)
    for key in ("lastAttemptAt", "nextRefreshAt"):
        if _stamp(cached.get(key)):
            result[key] = cached[key]
    return result


def _refresh_claimed(seed, previous, reader, normalize_item, write_json, attempt):
    global BUSY, NEXT_ATTEMPT
    now = _stamp(attempt)
    rows = []
    try:
        for reference, old in zip(seed["items"], previous["items"]):
            try:
                raw, stamp, stale = reader("/v0/subjects/" + str(reference["id"]), ttl=TTL)
                if not isinstance(raw, dict) or raw.get("id") != reference["id"] or raw.get("type") != 2 or raw.get("nsfw") is not False:
                    raise ValueError("精选作品来源不符")
                candidate = normalize_item(raw)
                candidate.update(metadataFetchedAt=stamp, metadataSource=reference["metadataSource"],
                                 sourceEpisodeTotal=raw.get("total_episodes"), metadataStale=bool(stale), nsfw=False)
                if not _usable(candidate, reference, _now()) or _stamp(stamp) < _stamp(old["metadataFetchedAt"]):
                    raise ValueError("精选作品版本不符")
                row = {**reference, **candidate, "origin": reference["origin"],
                       "selectionReason": reference["selectionReason"]}
            except Exception:
                row = {**deepcopy(old), "metadataStale": True}
            rows.append(row)
        now = _now()
        stale = any(row.get("metadataStale") or (now - _stamp(row["metadataFetchedAt"])).total_seconds() >= TTL for row in rows)
        deadline = now + timedelta(seconds=RETRY_SECONDS) if stale else max(now + timedelta(seconds=60), min(_stamp(row["metadataFetchedAt"]) + timedelta(seconds=TTL) for row in rows))
        payload = {**deepcopy(seed), "items": rows, "seed": False, "stale": stale,
                   "fetchedAt": min(_stamp(row["metadataFetchedAt"]) for row in rows).isoformat(),
                   "lastAttemptAt": attempt, "nextRefreshAt": deadline.isoformat()}
        write_json(FEATURED_FILE, payload)
        with LOCK:
            NEXT_ATTEMPT = deadline
    except Exception:
        # Local records still render when the disk is read-only.
        with LOCK:
            NEXT_ATTEMPT = now + timedelta(seconds=RETRY_SECONDS)
    finally:
        with LOCK:
            BUSY = False


def local_shelf():
    """Search both packaged collections, retaining refreshed metadata for duplicates."""
    try:
        featured = _restore(_seed(), _read(FEATURED_FILE), _now())
    except ValueError:
        featured = {}
    national = _read(ROOT / "data" / "national-shelf.json")
    rows = {}
    for shelf in (featured, national):
        for item in shelf.get("items") or []:
            if isinstance(item, dict) and isinstance(item.get("id"), int) and item.get("title"):
                rows.setdefault(item["id"], item)
    if not rows:
        return None
    return {**(featured or national), "items": list(rows.values())}


def featured_shelf(reader, normalize_item, write_json):
    """Return a complete local shelf; schedule at most one fixed-ID refresh."""
    global BUSY, NEXT_ATTEMPT
    now, seed = _now(), _seed()
    cached = _read(FEATURED_FILE)
    result = _restore(seed, cached, now)
    deadline = _stamp(cached.get("nextRefreshAt"))
    due = result["seed"] or deadline is None or deadline <= now
    with LOCK:
        if not due or BUSY or (NEXT_ATTEMPT is not None and NEXT_ATTEMPT > now):
            return result
        BUSY, NEXT_ATTEMPT = True, now + timedelta(seconds=RETRY_SECONDS)
    try:
        Thread(target=_refresh_claimed, args=(seed, result, reader, normalize_item, write_json, now.isoformat()),
               name="featured-anime-shelf", daemon=True).start()
    except RuntimeError:
        with LOCK:
            BUSY = False
    return result
