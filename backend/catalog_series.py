"""Bounded, on-demand animation continuations from Bangumi's public relations.

Only the main prequel/sequel chain is expanded. Side stories are selectable but
never become a new crawl frontier. A cached/current subject remains available
while a small background batch fills the list; failures retain verified data.
"""
from copy import deepcopy
from datetime import datetime, timezone
import re
from threading import Lock, Thread
import time

TTL = 86400
RETRY = 3600
RELATIONS_PER_BATCH = 4
DETAILS_PER_BATCH = 8
MAX_CHAIN_READS = 8
MAX_DEPTH = 7
MAX_ITEMS = 36
MAIN = {"前传", "续集", "主线故事", "本篇"}
SIDE = {"番外篇", "总集篇", "不同演绎"}
LOCK = Lock()
BUSY = set()
AFTER = {}

# IDs below were checked against public animation relationships on 2026-11-14.
# These three families also have local character/story material. They are routing
# hints only: every selectable entry still needs its own safe animation details.
TOPICS = {
    "naruto": {"root": 3425, "ids": {
        3425, 2782, 22107, 22109, 22108, 234552, 234731, 235203, 16605,
        16528, 4668, 20359, 22444, 33514, 38081, 109053, 39091, 16608, 467814,
    }, "name": re.compile(r"NARUTO|火影忍者", re.I)},
    "kimetsu": {"root": 245665, "ids": {
        245665, 350764, 291494, 328195, 369768, 441939, 501958,
        294137, 349032, 349033, 317002, 322102, 422759, 410499,
        484412, 469668, 569579,
    }, "name": re.compile(r"鬼滅の刃|鬼灭之刃")},
    "hei": {"root": 13603, "ids": {13603, 159725, 442114, 294880, 593863, 398151},
            "name": re.compile(r"罗小黑战记|羅小黒戦記")},
}


def positive_id(value):
    return value if isinstance(value, int) and not isinstance(value, bool) and 0 < value < 1_000_000_000 else None


def topic_for(identifier):
    return next((name for name, family in TOPICS.items() if identifier in family["ids"]), None)


def _stamp():
    return datetime.now(timezone.utc).isoformat()


def _text(value, limit=240):
    return re.sub(r"\s+", " ", value).strip()[:limit] if isinstance(value, str) else ""


def _kind(item, relation):
    if relation == "总集篇":
        return "总集篇"
    form = item.get("format")
    if form in {"剧场版", "电影"}:
        return "电影"
    if form in {"OVA", "OAD"}:
        return form
    if form in {"SP", "其他"} or re.search(r"特别篇|特別編", item.get("title", "")):
        return "特别篇"
    return {"TV": "TV动画", "WEB": "网络动画"}.get(form, "动画")


def _normalized(raw, normalize, candidate, stamp, stale):
    if (not isinstance(raw, dict) or raw.get("id") != candidate["id"]
            or raw.get("type") != 2 or raw.get("nsfw") is not False):
        return None
    item = normalize(raw)
    if not _text(item.get("title")):
        return None
    fields = ("id", "title", "original", "image", "date", "year", "format", "episodes", "url")
    result = {key: item.get(key, "") for key in fields}
    result.update(relation=candidate.get("relation", "本篇"),
                  relationFromId=candidate.get("fromId"),
                  kind=_kind(item, candidate.get("relation")),
                  sourceUrl="https://api.bgm.tv/v0/subjects/" + str(item["id"]),
                  fetchedAt=stamp, stale=bool(stale))
    return result


def _allowed(row, topic):
    if not isinstance(row, dict) or row.get("type") != 2 or not positive_id(row.get("id")):
        return False
    relation = row.get("relation")
    name = _text(row.get("name_cn")) + " " + _text(row.get("name"))
    # A film can be recorded as a derivative; unrelated spin-offs, crossovers,
    # character cameos and shared-world recommendations do not become seasons.
    film_derivative = relation == "衍生" and re.search(r"剧场版|劇場版|THE MOVIE", name, re.I)
    if relation not in MAIN | SIDE and not film_derivative:
        return False
    if topic:
        family = TOPICS[topic]
        if not family["name"].search(name):
            return False
        if topic == "naruto" and re.search(r"BORUTO|博人传|李洛克|ロック・リー", name, re.I):
            return False
    return True


def _fresh_state(root, current, peek, normalize):
    candidates = {str(root): {"id": root, "relation": "本篇", "fromId": None}}
    if current != root:
        candidates[str(current)] = {"id": current, "relation": "关联动画", "fromId": None}
    items = []
    for candidate in candidates.values():
        cached = peek(candidate["id"])
        if cached:
            item = _normalized(cached[0], normalize, candidate, cached[1], cached[2])
            if item:
                items.append(item)
    return {"schemaVersion": 1, "rootId": root, "items": items, "candidates": candidates,
            "relations": [], "sources": [], "visited": [], "pending": [{"id": root, "depth": 0}],
            "rejected": [], "partial": True, "stale": False, "relationStale": False, "bounded": False,
            "fetchedAt": None, "nextAttemptAt": 0, "error": None}


def _batch(state, topic, file, reader, peek, normalize, writer):
    root = state["rootId"]
    try:
        current = deepcopy(state)
        now = time.time()
        # Recheck a complete or failed/old scan from its root on the normal TTL.
        if current.get("restartAt", float("inf")) <= now:
            previous = current
            current = _fresh_state(root, root, peek, normalize)
            current.update(items=previous["items"], candidates=previous["candidates"],
                           relations=previous["relations"], sources=previous["sources"])
        visited = set(current["visited"])
        candidates = current["candidates"]
        pending = current["pending"]
        edges = {(r["fromId"], r["toId"], r["relation"]): r for r in current["relations"]}
        sources = set(current["sources"])
        failed = False
        read_count = 0
        pre_detail_reads = 0
        rejected = set(current["rejected"])
        while pending and read_count < RELATIONS_PER_BATCH:
            node = pending.pop(0)
            identifier, depth = node["id"], node["depth"]
            if identifier in visited:
                continue
            if len(visited) >= MAX_CHAIN_READS or depth > MAX_DEPTH:
                current["bounded"] = True
                continue
            if identifier in rejected:
                continue
            # Related rows omit nsfw. Verify a node as animation before reading
            # its relations, using the same small detail budget as the list.
            cached_node = peek(identifier)
            if not cached_node:
                if pre_detail_reads >= DETAILS_PER_BATCH:
                    pending.insert(0, node)
                    break
                pre_detail_reads += 1
                try:
                    raw_node, node_stamp, node_stale = reader("/v0/subjects/" + str(identifier), ttl=TTL)
                    cached_node = (raw_node, node_stamp, node_stale)
                except Exception:
                    pending.insert(0, node)
                    failed = True
                    break
            raw_node = cached_node[0]
            if (not isinstance(raw_node, dict) or raw_node.get("id") != identifier
                    or raw_node.get("type") != 2 or raw_node.get("nsfw") is not False):
                rejected.add(identifier)
                continue
            path = "/v0/subjects/" + str(identifier) + "/subjects"
            read_count += 1
            try:
                rows, stamp, stale = reader(path, ttl=TTL)
                if not isinstance(rows, list):
                    raise ValueError("关联资料格式无效")
            except Exception:
                pending.insert(0, node)
                failed = True
                break
            visited.add(identifier)
            sources.add("https://api.bgm.tv" + path)
            current["fetchedAt"] = stamp
            current["relationStale"] = bool(current.get("relationStale") or stale)
            # Put the main chain first so side-story volume cannot hide a season.
            accepted = sorted((row for row in rows if _allowed(row, topic)),
                              key=lambda row: (row.get("relation") not in MAIN, row["id"]))
            for row in accepted:
                related = row["id"]
                relation = _text(row.get("relation"), 30)
                if str(related) not in candidates and len(candidates) >= MAX_ITEMS:
                    current["bounded"] = True
                    continue
                existing = candidates.get(str(related))
                if existing is None or (relation in MAIN and existing.get("relation") not in MAIN and related != root):
                    candidates[str(related)] = {"id": related, "relation": relation, "fromId": identifier}
                edges[(identifier, related, relation)] = {
                    "fromId": identifier, "toId": related, "relation": relation,
                    "sourceUrl": "https://api.bgm.tv" + path,
                }
                if (relation in MAIN and related not in visited
                        and all(node["id"] != related for node in pending)):
                    pending.append({"id": related, "depth": depth + 1})
            if stale:
                # The shared reader only marks a cached response stale after a
                # failed public read. Retain it, then back off this whole batch.
                failed = True
                break

        verified = {str(row["id"]): row for row in current["items"]}
        need_details = []
        for key, candidate in candidates.items():
            if candidate["id"] in rejected:
                continue
            cached = peek(candidate["id"])
            item = _normalized(cached[0], normalize, candidate, cached[1], cached[2]) if cached else None
            if cached and item is None:
                rejected.add(candidate["id"])
                verified.pop(key, None)
            elif item:
                verified[key] = item
                if cached[2]:
                    need_details.append(candidate)
            else:
                need_details.append(candidate)
        need_details.sort(key=lambda candidate: (
            candidate["id"] != root, candidate.get("relation") not in MAIN,
            candidate["id"] not in visited, candidate["id"]))
        # Publish known seasons before slower side-story metadata requests.
        # A cold list must not hide a verified sequel behind the entire batch.
        current.update(
            items=sorted(verified.values(), key=lambda item: (item.get("date") or "9999", item["id"])),
            visited=sorted(visited), pending=pending, rejected=sorted(rejected),
            relations=list(edges.values()), sources=sorted(sources), partial=True,
            stale=bool(current.get("relationStale") or any(item.get("stale") for item in verified.values())),
            error="关联资料暂未更新，保留已核实条目。" if failed else None,
            lastAttemptAt=_stamp(), nextAttemptAt=time.time() + 1,
        )
        writer(file, current)
        detail_reads = 0
        if not failed:
            for candidate in need_details[:max(0, DETAILS_PER_BATCH - pre_detail_reads)]:
                detail_reads += 1
                path = "/v0/subjects/" + str(candidate["id"])
                try:
                    raw, stamp, stale = reader(path, ttl=TTL)
                    item = _normalized(raw, normalize, candidate, stamp, stale)
                except Exception:
                    failed = True
                    break
                if item:
                    verified[str(candidate["id"])] = item
                    sources.add("https://api.bgm.tv" + path)
                else:
                    rejected.add(candidate["id"])
                    verified.pop(str(candidate["id"]), None)
                if stale:
                    failed = True
                    break
        remaining = any(str(candidate["id"]) not in verified and candidate["id"] not in rejected
                        for candidate in candidates.values())
        # Missing rows can be continued in another bounded batch, but capped
        # graph edges are never repeatedly expanded to imply completeness.
        work_remains = bool(pending or remaining or len(need_details) > detail_reads)
        current.update(
            items=sorted(verified.values(), key=lambda item: (item.get("date") or "9999", item["id"])),
            visited=sorted(visited), pending=pending, rejected=sorted(rejected),
            relations=list(edges.values()), sources=sorted(sources),
            partial=bool(work_remains or current["bounded"] or failed),
            stale=bool(current.get("relationStale") or failed or any(item.get("stale") for item in verified.values())),
            error="关联资料暂未更新，保留已核实条目。" if failed else None,
            lastAttemptAt=_stamp(), nextAttemptAt=time.time() + (RETRY if failed else 1 if work_remains else TTL),
        )
        if not work_remains or failed:
            current["restartAt"] = time.time() + (RETRY if failed else TTL)
        writer(file, current)
        with LOCK:
            AFTER[root] = current["nextAttemptAt"]
    except Exception:
        # Disk/cache failure must not create a tight network loop on polling.
        with LOCK:
            AFTER[root] = time.time() + RETRY
    finally:
        with LOCK:
            BUSY.discard(root)


def series(identifier, *, reader, peek, normalize, writer, cache_root, read_cache):
    """Return immediately; schedule one bounded background job per series root."""
    if not re.fullmatch(r"[1-9]\d{0,8}", str(identifier)):
        raise ValueError("作品编号无效")
    identifier = int(identifier)
    topic = topic_for(identifier)
    root = TOPICS[topic]["root"] if topic else identifier
    file = cache_root / ("series-" + str(root) + ".json")
    state = read_cache(file)
    if (not isinstance(state, dict) or state.get("schemaVersion") != 1
            or state.get("rootId") != root or not isinstance(state.get("candidates"), dict)
            or not isinstance(state.get("items"), list)):
        state = _fresh_state(root, identifier, peek, normalize)
    # A selected version has its own source data even before its canonical
    # family scan has reached that node; never substitute the first season.
    items = {row["id"]: deepcopy(row) for row in state["items"] if isinstance(row, dict) and positive_id(row.get("id"))}
    cached = peek(identifier)
    candidate = state["candidates"].get(str(identifier), {"id": identifier, "relation": "本条目", "fromId": None})
    selected = _normalized(cached[0], normalize, candidate, cached[1], cached[2]) if cached else None
    if selected:
        items[identifier] = selected
    with LOCK:
        if time.time() >= max(state.get("nextAttemptAt", 0), AFTER.get(root, 0)) and root not in BUSY:
            BUSY.add(root)
            AFTER[root] = time.time() + 60
            try:
                Thread(target=_batch, args=(deepcopy(state), topic, file, reader, peek, normalize, writer),
                       name="public-animation-series", daemon=True).start()
            except RuntimeError:
                BUSY.discard(root)
        refreshing = root in BUSY
    return {
        "currentId": identifier, "rootId": root, "topic": topic,
        "items": sorted(items.values(), key=lambda item: (item.get("date") or "9999", item["id"])),
        "relations": deepcopy(state.get("relations", [])), "sources": list(state.get("sources", [])),
        "source": "Bangumi 公开动画关联", "fetchedAt": state.get("fetchedAt"),
        "partial": bool(state.get("partial", True)),
        "stale": bool(state.get("stale") or any(item.get("stale") for item in items.values())),
        "refreshing": refreshing, "continuing": bool(state.get("pending") or any(
            str(row["id"]) not in {str(item["id"]) for item in state["items"]}
            and row["id"] not in state.get("rejected", []) for row in state["candidates"].values()))
            and not state.get("error"),
        "message": state.get("error") or ("按公开关联整理，未必包含全部版本。" if state.get("partial", True) else "仅列出已核实的关联动画；集数对应当前条目。"),
    }
