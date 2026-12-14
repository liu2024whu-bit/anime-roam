"""WHU MaaS extraction for the independent Beijing course example."""
import re

from . import whu_maas
from .paths import ROOT


def response_places(body):
    places = whu_maas.response_object(body)["places"]
    if not isinstance(places, list) or not 1 <= len(places) <= 16:
        raise ValueError("Unexpected extraction result")
    if not all(isinstance(place, str) and re.fullmatch(r"[\u3400-\u9fff]{2,28}", place.strip()) for place in places):
        raise ValueError("Unexpected extraction result")
    return list(dict.fromkeys(place.strip() for place in places))


def extract():
    question = (ROOT / "data" / "beijing-case.txt").read_text(encoding="utf-8").strip()
    system = '从题干提取景点全称，保留原文顺序并去重。只返回 JSON 对象 {"places":["景点名称"]}。'
    body = whu_maas.complete(system, question)
    return {"places": response_places(body), "model": body.get("model", whu_maas.MODEL)}


if __name__ == "__main__":
    whu_maas.configure_windows()
