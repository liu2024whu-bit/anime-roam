"""Short-lived, per-browser service credentials for the HTTPS preview."""
from dataclasses import dataclass, field
from http.cookies import SimpleCookie, CookieError
import re
from secrets import compare_digest, token_urlsafe
from threading import Lock
from time import monotonic


COOKIE = "__Host-roam-services"
MAX_AGE = 3600
MAX_SESSIONS = 128


@dataclass(frozen=True, slots=True)
class Services:
    map_key: str = field(default="", repr=False)
    ai_key: str = field(default="", repr=False)

    def status(self):
        return {"sharing": True, "map": bool(self.map_key), "ai": bool(self.ai_key), "minutes": MAX_AGE // 60}


def configured(payload, current):
    if not isinstance(payload, dict) or not payload or set(payload) - {"map", "ai", "clear"}:
        raise ValueError("请填写需要启用的服务。")
    if set(payload) == {"clear"} and payload["clear"] is True:
        return Services()
    if "clear" in payload or not all(isinstance(value, str) for value in payload.values()):
        raise ValueError("配置格式有误。")
    map_key = payload.get("map", "").strip()
    ai_key = payload.get("ai", "").strip()
    if map_key and not re.fullmatch(r"[A-Za-z0-9]{16,64}", map_key):
        raise ValueError("百度地图 AK 的格式有误。")
    if ai_key and not re.fullmatch(r"[\x21-\x7e]{8,256}", ai_key):
        raise ValueError("武大 AI 密钥的格式有误。")
    if not map_key and not ai_key:
        raise ValueError("请填写一个服务的密钥。")
    return Services(map_key or current.map_key, ai_key or current.ai_key)


class ShareAccess:
    def __init__(self, *, demo=False):
        self.demo = demo
        self.host = ""
        self.bridge_key = token_urlsafe(32)
        self.instance_id = token_urlsafe(16)
        self._sessions = {}
        self._lock = Lock()

    def is_gateway(self, supplied):
        return bool(supplied and compare_digest(supplied.encode("utf-8"), self.bridge_key.encode("ascii")))

    @property
    def origin(self):
        return f"https://{self.host}" if self.host else ""

    @staticmethod
    def _cookie_id(header):
        try:
            value = SimpleCookie(header).get(COOKIE)
        except CookieError:
            return ""
        if value and re.fullmatch(r"[-_A-Za-z0-9]{43}", value.value):
            return value.value
        return ""

    def read(self, header):
        session = self._cookie_id(header)
        with self._lock:
            if session in self._sessions:
                expires, keys = self._sessions[session]
                if expires > monotonic():
                    return keys
                del self._sessions[session]
        return Services()

    def _expire(self, now):
        for session, (expires, _) in tuple(self._sessions.items()):
            if expires <= now:
                del self._sessions[session]

    def expire(self):
        with self._lock:
            self._expire(monotonic())

    def write(self, header, payload):
        previous = self._cookie_id(header)
        with self._lock:
            now = monotonic()
            self._expire(now)
            _, current = self._sessions.get(previous, (0, Services()))
            services = configured(payload, current)
            self._sessions.pop(previous, None)
            session = ""
            if services.map_key or services.ai_key:
                if len(self._sessions) >= MAX_SESSIONS:
                    raise OverflowError("在线配置暂时繁忙，请稍后再试。")
                session = token_urlsafe(32)
                self._sessions[session] = (now + MAX_AGE, services)
        cookie = f"{COOKIE}={session}; Path=/; Secure; HttpOnly; SameSite=Strict"
        if not session:
            cookie += "; Max-Age=0"
        return services, cookie
