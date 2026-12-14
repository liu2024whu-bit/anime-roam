"""WHU MaaS requests and credential isolation for the active session."""
from contextlib import contextmanager
from contextvars import ContextVar
import json
import os
from time import monotonic
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from . import windows_credentials
from .service_secrets import service_secret

ENDPOINT = "https://maas.whu.edu.cn/v1/chat/completions"
MODEL = "deepseek-v4-flash"
FALLBACK_MODEL = "qwen-flash"
CREDENTIAL_TARGET = "AnimeRoam/WHU-MaaS"
_visitor_key = ContextVar("visitor_maas_key", default=None)


class DirectOnly(HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, url):
        return None


@contextmanager
def visitor_credentials(key):
    request = _visitor_key.set(key)
    try:
        yield
    finally:
        _visitor_key.reset(request)


def uses_visitor_credentials():
    return _visitor_key.get() is not None


def demo_key():
    return service_secret("ROAM_WHU_DEMO_KEY")


def api_key():
    visitor = _visitor_key.get()
    if visitor is not None:
        return visitor
    return os.environ.get("ROAM_WHU_API_KEY", "").strip() or windows_credentials.read(CREDENTIAL_TARGET)


def available():
    return bool(api_key())


def response_object(body):
    message = body["choices"][0]["message"]["content"]
    if not isinstance(message, str) or "{" not in message:
        raise ValueError("Unexpected extraction result")
    # MaaS may surround the JSON with Markdown or an explanation.
    result, _ = json.JSONDecoder().raw_decode(message[message.index("{"):])
    return result


def _complete(model, key, system, content, timeout):
    message = {
        "model": model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": content},
        ],
        "temperature": 0,
    }
    request = Request(ENDPOINT, data=json.dumps(message, ensure_ascii=False).encode("utf-8"),
                      headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
                      method="POST")
    with build_opener(DirectOnly()).open(request, timeout=timeout) as response:
        result = response.read(131_073)
    if len(result) > 131_072:
        raise ValueError("Response exceeds size limit")
    body = json.loads(result)
    if not isinstance(body, dict):
        raise ValueError("Unexpected completion response")
    return {**body, "model": model}


def complete(system, content):
    key = api_key()
    if not key:
        raise ValueError("WHU MaaS is unconfigured")
    deadline = monotonic() + 16
    try:
        return _complete(MODEL, key, system, content, 12)
    except HTTPError as error:
        remaining = deadline - monotonic()
        if error.code not in {500, 502, 503, 504} or MODEL == FALLBACK_MODEL or remaining < 1:
            raise
        error.close()
    return _complete(FALLBACK_MODEL, key, system, content, min(12, remaining))


def configure_windows():
    """Let the user save the MaaS key directly to Windows Credential Manager."""
    from tkinter import Tk, messagebox, simpledialog

    root = Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    try:
        if not windows_credentials.available():
            messagebox.showerror("武大 MaaS", "当前 Python 无法访问 Windows 凭据管理器。", parent=root)
            return

        key = simpledialog.askstring(
            "武大 MaaS", f"在本机配置 {MODEL} 的虚拟密钥\n确定后保存到 Windows 凭据管理器",
            show="●", parent=root,
        )
        if not key or not key.strip():
            return

        if not windows_credentials.save(CREDENTIAL_TARGET, key.strip(), account="MaaS"):
            messagebox.showerror("武大 MaaS", "无法保存到 Windows 凭据管理器。", parent=root)
    finally:
        root.destroy()


if __name__ == "__main__":
    configure_windows()
