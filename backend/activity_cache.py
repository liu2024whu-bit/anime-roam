"""Pure selection and deadline rules for local public activity snapshots.

Successful range timestamps select data; attempt timestamps only control retry
delays. A newer writer that knows fewer ranges cannot renew or erase the others.
"""
from copy import deepcopy
from datetime import datetime, timezone

from .activity_search import matches_work, positive_id
from .activity_discovery import normalize_cities
from .refresh_timing import refresh_delay


def timestamp(value, *, now=None):
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if stamp.tzinfo is None or (now is not None and stamp > now):
            return None
        return stamp.astimezone(timezone.utc)
    except (AttributeError, TypeError, ValueError, OverflowError):
        return None


def latest_timestamp(values, *, now=None):
    valid = [stamp for value in values if (stamp := timestamp(value, now=now)) is not None]
    return max(valid).isoformat() if valid else None


def scope_key(scope):
    return "search:" + str(scope.get("work")) if scope.get("kind") == "search" else str(scope.get("area"))


def _count(value):
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else 0


def _legacy_ranges(value, plans, items, existing):
    """Recover missing memberships, without reviving an authoritative empty range."""
    by_key = {scope_key(plan): plan for plan in plans}
    searches = {plan["keyword"]: plan for plan in plans if plan["kind"] == "search"}
    by_work = {plan["work"]: plan for plan in searches.values()}
    grouped = {}
    for item in items:
        keys = set()
        for area in item.get("sourceRanges", []) if isinstance(item.get("sourceRanges"), list) else []:
            if isinstance(area, int) and not isinstance(area, bool) and str(area) in by_key:
                keys.add(str(area))
        for keyword in item.get("sourceSearches", []) if isinstance(item.get("sourceSearches"), list) else []:
            if isinstance(keyword, str) and keyword in searches:
                keys.add(scope_key(searches[keyword]))
        work = item.get("work")
        if work in by_work and matches_work(work, item.get("title")) and not item.get("workInferred"):
            keys.add(scope_key(by_work[work]))
        if not keys and not existing:
            keys.add("-1")
        for key in keys - existing:
            grouped.setdefault(key, []).append(deepcopy(item))
    return {key: {**by_key[key], "items": rows, "updatedAt": value.get("updatedAt"),
                  "projectIds": [row["projectId"] for row in rows],
                  "directoryRecords": len(rows), "legacyItemsOnly": True}
            for key, rows in grouped.items()}


def select_local_ranges(values, plans, *, normalize_items, now):
    """Return range data, directory data and detail evidence without any I/O.

    Empty successful ranges are data too. Broken containers are skipped; valid
    rows in partly damaged lists remain usable. Source health supplies attempts
    only for the ranges it actually describes, never for newly added searches.
    """
    by_key = {scope_key(plan): plan for plan in plans}
    candidates = {key: [] for key in by_key}
    attempts = {key: [] for key in by_key}
    evidence, directories, global_attempts = [], [], []
    for value in values:
        if not isinstance(value, dict):
            continue
        top_items = normalize_items(value.get("items"))
        evidence.extend(top_items)
        global_attempts.append(value.get("lastAttemptAt"))
        health = {}
        for source in value.get("sources", []) if isinstance(value.get("sources"), list) else []:
            if not isinstance(source, dict) or source.get("id") != "bilibili-show":
                continue
            for scope in source.get("ranges", []) if isinstance(source.get("ranges"), list) else []:
                if isinstance(scope, dict) and (key := scope_key(scope)) in by_key:
                    health[key] = scope
        raw_ranges = value.get("rangeSnapshots")
        raw_ranges = raw_ranges if isinstance(raw_ranges, dict) else {}
        usable = {}
        for key, raw in raw_ranges.items():
            if key not in by_key or not isinstance(raw, dict) or not isinstance(raw.get("items"), list):
                continue
            rows = normalize_items(raw["items"])
            evidence.extend(rows)
            if raw["items"] and not rows:
                continue
            usable[key] = {**deepcopy(raw), "items": rows}
        usable.update(_legacy_ranges(value, plans, top_items, set(usable)))
        attempted = value.get("attemptedRangeKeys")
        attempted = attempted if isinstance(attempted, list) else []
        for key in by_key:
            previous_health = health.get(key, {})
            raw = usable.get(key)
            attempts[key].extend((previous_health.get("lastAttemptAt"), previous_health.get("checkedAt")))
            if key in attempted:
                attempts[key].append(value.get("lastAttemptAt"))
            if raw is None:
                continue
            attempts[key].extend((raw.get("lastAttemptAt"), raw.get("updatedAt")))
            updated = latest_timestamp((raw.get("updatedAt"),), now=now)
            if updated is None:
                updated = latest_timestamp((previous_health.get("updatedAt"),), now=now)
            candidates[key].append((timestamp(updated) or datetime.min.replace(tzinfo=timezone.utc),
                                    {**raw, **by_key[key], "updatedAt": updated}))
        directory = value.get("cityDirectory")
        if isinstance(directory, dict):
            directories.append(directory)

    ranges = {}
    for key, plan in by_key.items():
        selected = max(candidates[key], key=lambda candidate: candidate[0])[1] if candidates[key] else {}
        rows = selected.get("items", [])
        # Incremental city writers may know different pages of the same scope.
        # Absence from a recommendation page cannot erase another verified page.
        if plan["kind"] == "city" and any(candidate[1].get("incremental") for candidate in candidates[key]):
            incremental = [(stamp, candidate) for stamp, candidate in candidates[key] if candidate.get("incremental")]
            # Each incremental snapshot already contains its inherited baseline.
            # Older full seeds must not resurrect rows a later full refresh had
            # removed before incrementing began. Later full snapshots may add
            # newly verified rows without erasing other incremental pages.
            baseline = max(timestamp(candidate.get("baselineAt"), now=now) or stamp
                           for stamp, candidate in incremental)
            eligible = [candidate for stamp, candidate in candidates[key]
                        if candidate.get("incremental") or stamp >= baseline]
            rows = [row for candidate in eligible for row in candidate.get("items", [])]
            selected = {**selected, "incremental": True}
        # List fields prefer the latest row; detail evidence is applied separately.
        rows = sorted(rows, key=lambda row: timestamp(row.get("fetchedAt"), now=now) or
                      datetime.min.replace(tzinfo=timezone.utc), reverse=True)
        unique = {}
        for row in rows:
            unique.setdefault(row["projectId"], row)
        identifiers = selected.get("projectIds")
        identifiers = identifiers if isinstance(identifiers, list) else []
        identifiers = {identifier for raw in identifiers if (identifier := positive_id(raw)) is not None}
        identifiers.update(unique)
        ranges[key] = {**selected, **plan, "items": list(unique.values()),
                       "projectIds": sorted(identifiers),
                       "directoryRecords": max(_count(selected.get("directoryRecords")), len(identifiers)),
                       "updatedAt": selected.get("updatedAt"),
                       "lastAttemptAt": latest_timestamp(attempts[key], now=now)}
        for field in ("matchedRecords", "expiredRecords", "mismatchedRecords", "invalidRecords",
                      "unavailableRecords", "duplicateRecords"):
            if plan["kind"] == "search":
                ranges[key][field] = _count(selected.get(field))
        ranges[key]["isLastBrush"] = selected.get("isLastBrush") is True

    directory = deepcopy(max(directories, key=lambda data: (
        bool(data.get("complete") and normalize_cities(data.get("cities"), legacy=True)),
        timestamp(data.get("updatedAt"), now=now) or datetime.min.replace(tzinfo=timezone.utc),
        timestamp(data.get("lastAttemptAt"), now=now) or datetime.min.replace(tzinfo=timezone.utc)
    ))) if directories else {}
    if directories:
        directory["updatedAt"] = latest_timestamp((directory.get("updatedAt"),), now=now)
        directory["lastAttemptAt"] = latest_timestamp((data.get("lastAttemptAt") for data in directories), now=now)
        raw_cities = directory.get("cities")
        directory["cities"] = normalize_cities(raw_cities, legacy=True)
        if directory.get("directoryVersion") != 2:
            # Keep the compatible shape of old five-city caches. Rich fields
            # become authoritative only after a verified full directory read.
            directory["cities"] = [{"name": row["name"], "id": row["id"]} for row in directory["cities"]]
    return ranges, directory, evidence, latest_timestamp(global_attempts, now=now)


def range_refresh_delay(snapshot, interval, plans, *, now=None):
    """The earliest due range owns the worker; a failed attempt gets normal backoff."""
    now = now or datetime.now(timezone.utc)
    ranges = snapshot.get("rangeSnapshots")
    ranges = ranges if isinstance(ranges, dict) else {}
    attempted = snapshot.get("attemptedRangeKeys")
    attempted = attempted if isinstance(attempted, list) else []
    delays = []
    for plan in plans:
        key = scope_key(plan)
        scope = ranges.get(key)
        scope = scope if isinstance(scope, dict) else {}
        attempt = scope.get("lastAttemptAt")
        if key in attempted:
            attempt = latest_timestamp((attempt, snapshot.get("lastAttemptAt")), now=now)
        delay = refresh_delay({"lastAttemptAt": attempt, "updatedAt": scope.get("updatedAt")}, interval, now=now)
        retry = timestamp(scope.get("nextRetryAt"), now=None)
        if retry is not None:
            delay = max(delay, max(0, (retry - now).total_seconds()))
        delays.append(delay)
    return min(delays, default=0)
