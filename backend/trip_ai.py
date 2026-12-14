"""Ask MaaS for visit lengths along an already planned route."""
import json

from . import whu_maas

KINDS = {"fair", "exhibit", "film", "performance", "pop-up", "books", "venue"}
LENGTHS = {20, 30, 45, 60, 90, 120}
SYSTEM = (
    "为一天的动漫出游估算停留时间。stops 已按道路规划的顺序排列，列出地点类型和是否有当日活动。"
    "fair 为漫展，exhibit 为展览，film 为电影，performance 为定时演出，"
    "pop-up 为快闪或周边店，books 为漫画书店，venue 为其他场馆。"
    "legs 是按出行方式粗分的两站距离，0 为同址，1 为近，2 为中，3 为远。"
    "保留 stops 的顺序，根据场馆类型、当天活动和站间距离建议各站停留时间。"
    "minutes 从 20、30、45、60、90、120 中选择。"
    '仅返回 JSON 对象 {"visits":[{"index":0,"minutes":60}]}。index 是从 0 开始的地点下标，每站出现一次。'
)


def validate(payload):
    if not isinstance(payload, dict) or set(payload) != {"mode", "stops", "legs"}:
        raise ValueError("行程参数无效")
    mode, stops, legs = payload["mode"], payload["stops"], payload["legs"]
    if mode not in ("walk", "drive", "transit") or not isinstance(stops, list) or not 2 <= len(stops) <= 6:
        raise ValueError("请选择同城的 2 至 6 站")
    for stop in stops:
        if (not isinstance(stop, list) or len(stop) != 2 or
                not isinstance(stop[0], str) or stop[0] not in KINDS or type(stop[1]) is not bool):
            raise ValueError("地点类型无效")
    size = len(stops)
    if not isinstance(legs, list) or len(legs) != size:
        raise ValueError("地点距离无效")
    for row in legs:
        if (not isinstance(row, list) or len(row) != size or
                any(type(cell) is not int or not 0 <= cell <= 3 for cell in row)):
            raise ValueError("地点距离无效")
    if any(legs[i][i] != 0 or any(legs[i][j] != legs[j][i] for j in range(i)) for i in range(size)):
        raise ValueError("地点距离无效")
    return payload


def visits_from_response(body, size):
    result = whu_maas.response_object(body)
    visits = result.get("visits") if isinstance(result, dict) else None
    if not isinstance(visits, list) or len(visits) != size:
        raise ValueError("行程未包含全部地点")
    seen = set()
    schedule = []
    for visit in visits:
        if not isinstance(visit, dict) or set(visit) != {"index", "minutes"}:
            raise ValueError("行程结果格式无效")
        index, minutes = visit["index"], visit["minutes"]
        if (type(index) is not int or not 0 <= index < size or index in seen or
                type(minutes) is not int or minutes not in LENGTHS):
            raise ValueError("行程结果包含无效地点或停留时间")
        seen.add(index)
        schedule.append({"index": index, "minutes": minutes})
    return schedule


def arrange(payload):
    data = validate(payload)
    body = whu_maas.complete(SYSTEM, json.dumps(data, separators=(",", ":")))
    return {"visits": visits_from_response(body, len(data["stops"])), "model": body.get("model", whu_maas.MODEL)}
