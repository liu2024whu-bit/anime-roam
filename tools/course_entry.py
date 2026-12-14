"""生成一张课程站可选的作品入口页，保留旧书签的常用栏目。"""
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tools.check_cloud import configured_host


def entry_html(host):
    if not re.fullmatch(r"[a-zA-Z0-9.-]+(?::[0-9]{1,5})?", host):
        raise ValueError("请提供独立的 HTTPS 域名。")
    return f"""<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>次元漫游</title>
<style>
body{{margin:0;display:grid;min-height:95vh;place-items:center;background:#f7f4ed;color:#253c32;font:17px system-ui}}
a{{color:inherit;text-underline-offset:.4em}}
</style>
<main><h1>次元漫游</h1><a id="site" href="https://{host}/">进入网站 →</a></main>
<script>
const target = new URL(document.getElementById("site").href);
const route = location.hash.split("?")[0];
if (["#/map", "#/discover", "#/news", "#/arcade", "#/calendar", "#/about"].includes(route)) target.hash = route;
location.replace(target.href);
</script>
</html>"""


if __name__ == "__main__":
    try:
        sys.stdout.buffer.write(entry_html(configured_host()).encode("utf-8"))
    except ValueError as exc:
        sys.exit(str(exc))
