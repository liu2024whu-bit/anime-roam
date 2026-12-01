"""Use MaaS to introduce the site's public cast after a local match."""
from functools import lru_cache
import json
import re

from . import beijing_ai

ROLES = {
    "kakashi": ("旗木卡卡西", "火影忍者", "第七班的指导上忍，学生是鸣人、佐助和小樱。擅长雷切。"),
    "obito": ("宇智波带土", "火影忍者", "少年时期是水门班的成员，与卡卡西和野原琳同队。曾立志成为火影。"),
    "giyu": ("富冈义勇", "鬼灭之刃", "鬼杀队的水柱，擅长水之呼吸。故事开头与炭治郎、祢豆子相遇。"),
    "xiaohei": ("罗小黑", "罗小黑战记", "能化作黑猫的猫妖，在与无限同行的旅途中认识人类与妖精的世界。"),
    "tanjiro": ("灶门炭治郎", "鬼灭之刃", "鬼杀队剑士。为了让变成鬼的妹妹祢豆子恢复成人而踏上旅程。"),
    "wuxian": ("无限", "罗小黑战记", "妖灵会馆的执行者，旅途中结识小黑，后来成为他的师父。"),
}

SYSTEM = (
    "你是动漫人物专题的编辑。只根据给出的公开设定，用简洁中文介绍角色在作品中的身份"
    "与如何从故事开头认识这个角色，60 至 120 字。不要补充未提供的设定、剧透、链接或个人信息。"
    '只输出 JSON 对象 {"summary":"角色介绍"}。'
)


@lru_cache(maxsize=len(ROLES))
def introduce(role_id):
    name, work, context = ROLES[role_id]
    facts = json.dumps({"name": name, "work": work, "context": context}, ensure_ascii=False)
    body = beijing_ai.complete(SYSTEM, facts)
    answer = beijing_ai.response_object(body)
    if not isinstance(answer, dict) or not isinstance(answer.get("summary"), str):
        raise ValueError("Invalid character introduction")
    summary = " ".join(answer["summary"].split())
    if not 12 <= len(summary) <= 180 or re.search(r"https?://|www\.|[<>{}@]|\d{6,}", summary, re.I):
        raise ValueError("Invalid character introduction")
    return {"summary": summary, "model": body.get("model", beijing_ai.MODEL)}
