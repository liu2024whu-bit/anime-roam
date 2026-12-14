"""Prepare public reference portraits for the browser's character feature extractor."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import sys
from unicodedata import normalize
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from PIL import Image

PROJECT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT))
from backend import catalog, characters

SERIES = (
    (159725, "罗小黑战记", (442114,), 12),
    (3425, "火影忍者", (2782,), 14),
    (245665, "鬼灭之刃", (501958,), 14),
    (320224, "时光代理人", (), 8),
    (244008, "刺客伍六七", (), 9),
    (153197, "斗破苍穹", (345781,), 10),
    (223147, "凡人修仙传", (), 8),
    (199425, "斗罗大陆", (252950,), 8),
    (383308, "哪吒之魔童闹海", (), 9),
    (440095, "浪浪山小妖怪", (), 8),
    (305515, "雾山五行", (), 8),
    (336268, "灵笼", (), 8),
    (183957, "大理寺日志", (), 8),
    (14830, "大鱼·海棠", (), 6),
    (265554, "白蛇：缘起", (), 6),
    (401777, "原神", (284157,), 18),
    (400602, "葬送的芙莉莲", (), 9),
    (329906, "间谍过家家", (), 8),
    (395378, "迷宫饭", (), 8),
    (328609, "孤独摇滚！", (), 8),
    (420628, "药屋少女的呢喃", (), 8),
    (975, "海贼王", (), 12),
    (294993, "咒术回战", (), 12),
    (55770, "进击的巨人", (), 9),
    (160209, "你的名字。", (), 7),
    (311, "千与千寻", (), 8),
    (183878, "紫罗兰永恒花园", (), 7),
    (259, "夏目友人帐", (), 7),
    (394621, "排球少年！！", (), 8),
    (386809, "我推的孩子", (), 8),
    (286339, "眷思量", (), 8),
    (1424, "轻音少女", (), 7),
    (446288, "落凡尘", (), 6),
    (115908, "吹响吧！上低音号", (), 7),
)

COMMON_NAMES = {
    "うずまきナルト": "漩涡鸣人", "うちはサスケ": "宇智波佐助", "はたけカカシ": "旗木卡卡西",
    "うちはオビト": "宇智波带土", "春野サクラ": "春野樱", "日向ヒナタ": "日向雏田",
    "ロック・リー": "李洛克", "テマリ": "手鞠", "我愛羅": "我爱罗",
    "竈門炭治郎": "灶门炭治郎", "竈門禰豆子": "灶门祢豆子", "我妻善逸": "我妻善逸",
    "嘴平伊之助": "嘴平伊之助", "冨岡義勇": "富冈义勇", "胡蝶しのぶ": "蝴蝶忍",
    "煉獄杏寿郎": "炼狱杏寿郎", "栗花落カナヲ": "栗花落香奈乎", "鬼舞辻無惨": "鬼舞辻无惨",
    "宇髄天元": "宇髓天元", "時透無一郎": "时透无一郎", "うちはイタチ": "宇智波鼬",
    "フリーレン": "芙莉莲", "フェルン": "菲伦", "ヒンメル": "辛美尔", "シュタルク": "休塔尔克",
    "フランメ": "伏拉梅", "アイゼン": "艾泽", "ハイター": "海塔",
    "アーニャ・フォージャー": "阿尼亚·福杰", "ロイド・フォージャー": "洛伊德·福杰",
    "ヨル・フォージャー": "约尔·福杰", "ボンド・フォージャー": "邦德·福杰",
    "ダミアン・デズモンド": "达米安·德斯蒙", "ベッキー・ブラックベル": "贝姬·布莱克贝尔",
    "ヘンリー・ヘンダーソン": "亨利·亨德森", "ユーリ・ブライア": "尤里·布莱尔",
    "ライオス・トーデン": "莱欧斯·托登", "マルシル・ドナトー": "玛露希尔·多纳托",
    "チルチャック・ティムズ": "奇尔查克·蒂姆兹", "センシ": "先西",
    "後藤ひとり": "后藤一里", "伊地知虹夏": "伊地知虹夏", "山田リョウ": "山田凉", "喜多郁代": "喜多郁代",
    "モンキー・D・ルフィ": "蒙奇·D·路飞", "ロロノア・ゾロ": "罗罗诺亚·索隆",
    "ナミ": "娜美", "サンジ": "山治", "ウソップ": "乌索普", "ニコ・ロビン": "妮可·罗宾",
    "トニートニー・チョッパー": "托尼托尼·乔巴", "フランキー": "弗兰奇", "ブルック": "布鲁克",
    "エレン・イェーガー": "艾伦·耶格尔", "ミカサ・アッカーマン": "三笠·阿克曼",
    "アルミン・アルレルト": "阿尔敏·阿诺德", "リヴァイ": "利威尔",
    "宮水三葉": "宫水三叶", "立花瀧": "立花泷", "荻野千尋": "荻野千寻", "ハク": "白龙", "湯婆婆": "汤婆婆",
    "ヴァイオレット・エヴァーガーデン": "薇尔莉特·伊芙加登", "ニャンコ先生": "猫咪老师",
    "星野アイ": "星野爱", "星野アクア": "星野阿库亚", "星野ルビー": "星野露比", "有馬かな": "有马加奈",
    "平沢唯": "平泽唯", "平沢憂": "平泽忧", "真鍋和": "真锅和", "山中さわ子": "山中佐和子",
    "加藤葉月": "加藤叶月", "川島緑輝": "川岛绿辉", "高坂麗奈": "高坂丽奈", "田中あすか": "田中明日香",
    "中世古香織": "中世古香织", "塚本秀一": "冢本秀一",
}
SERIES_ALIASES = {975: ("航海王",)}
PREFERRED = {
    159725: ("罗小黑", "无限", "风息", "洛竹", "鹿野", "哪吒"),
    3425: ("旗木卡卡西", "宇智波带土", "漩涡鸣人", "宇智波佐助", "春野樱", "李洛克"),
    1424: ("平泽唯", "秋山澪", "田井中律", "琴吹紬", "中野梓"),
}
EXCLUDED = {182097, 5875, 17529}  # Organizations and unnamed crowds.


def public_portrait(row, work, directory, previous):
    url = characters._avatar(row.get("images"), row["id"])
    original = row.get("name")
    if not url or not isinstance(original, str) or not original.strip() or len(original) > 100:
        return None
    filename = f"{row['id']}.rgba"
    name = COMMON_NAMES.get(original, row.get("name_cn") or original)
    role = {"id": row["id"], "work": work, "name": name, "image": url, "frame": filename}
    if name != original:
        role["original"] = original
    frame = directory / filename
    if previous.get(role["id"]) == url and frame.is_file() and frame.stat().st_size == 320 * 320 * 4:
        return role
    request = Request(url, headers={"User-Agent": "AnimeRoam/2.0"})
    try:
        with urlopen(request, timeout=9) as response:
            if urlsplit(response.url).hostname != "lain.bgm.tv":
                return None
            raw = response.read(1_200_001)
        if len(raw) > 1_200_000:
            return None
        with Image.open(BytesIO(raw)) as photo:
            if photo.width * photo.height > 2_000_000 or min(photo.size) < 60:
                return None
            # Follow the upload tool's square crop and neutral background.
            width, height = photo.size
            side = min(photo.size)
            x = (width - side) / 2
            y = (height - side) * (.1 if height >= width * 1.4 else .5)
            photo = photo.convert("RGBA")
            canvas = Image.new("RGBA", photo.size, "#e9e7e2")
            canvas.alpha_composite(photo)
            pixels = canvas.crop((round(x), round(y), round(x + side), round(y + side)))
            pixels = pixels.resize((320, 320), Image.Resampling.BILINEAR)
            frame.write_bytes(pixels.tobytes())
    except (OSError, ValueError, Image.DecompressionBombError):
        return None
    return role


def title_key(value):
    return re.sub(r"[\W_]+", "", normalize("NFKC", value).casefold())


def cast_of(identifier, expected=""):
    subject, _, _ = catalog.public_json(f"/v0/subjects/{identifier}", ttl=86400)
    if not isinstance(subject, dict) or subject.get("nsfw") or subject.get("type") not in (2, 4):
        raise ValueError("作品不在动画或游戏资料范围内")
    title = subject.get("name_cn") or subject.get("name") or ""
    if expected and not any(title_key(name) in title_key(title) for name in (expected, *SERIES_ALIASES.get(identifier, ()))):
        raise ValueError(f"条目标题与预期不同：{title}")
    cast, _, _ = catalog.public_json(f"/v0/subjects/{identifier}/characters", ttl=86400)
    return [
        row for row in cast if isinstance(row, dict) and type(row.get("id")) is int and
        row.get("relation") in {"主角", "配角"} and not row.get("nsfw")
    ]


def portraits(roles, directory):
    columns, size = min(16, len(roles)), 80
    rows = (len(roles) + columns - 1) // columns
    sheet = Image.new("RGB", (columns * size, rows * size), "#e9e7e2")
    for index, role in enumerate(roles):
        frame = (directory / role["frame"]).read_bytes()
        image = Image.frombytes("RGBA", (320, 320), frame).convert("RGB")
        sheet.paste(image.resize((size, size), Image.Resampling.LANCZOS),
                    ((index % columns) * size, (index // columns) * size))
    encoded = BytesIO()
    sheet.save(encoded, "WEBP", quality=80)
    body = encoded.getvalue()
    name = "reference-portraits-" + sha256(body).hexdigest()[:12] + ".webp"
    (directory / name).write_bytes(body)
    return {"file": name, "columns": columns, "rows": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--work", type=int, action="append",
                        choices=[identifier for identifier, *_ in SERIES],
                        help="build portraits for one work; repeat to select more works")
    args = parser.parse_args()
    if args.output is None:
        args.output = PROJECT / ".work" / ("character-atlas-batch" if args.work else "character-atlas")
    args.output.mkdir(parents=True, exist_ok=True)
    existing = catalog.cached_json(args.output / "portraits.json") or {}
    previous = {role["id"]: role["image"] for role in existing.get("roles", [])}
    works, roles, seen_ids = [], [], set()
    with ThreadPoolExecutor(max_workers=5) as pool:
        for work, title, editions, limit in SERIES:
            if args.work and work not in args.work:
                continue
            try:
                rows = cast_of(work, title)
            except (ValueError, OSError) as error:
                print(title, error, flush=True)
                continue
            for edition in editions:
                try:
                    rows += cast_of(edition)
                except (ValueError, OSError) as error:
                    print(title, edition, error, flush=True)
            preferred = PREFERRED.get(work, ())
            rows.sort(key=lambda row: (
                COMMON_NAMES.get(row.get("name"), row.get("name")) not in preferred,
                row["relation"] != "主角",
            ))
            eligible = {}
            for row in rows:
                if row["id"] not in seen_ids and row["id"] not in EXCLUDED and characters._avatar(row.get("images"), row["id"]):
                    eligible.setdefault(row["id"], row)
            available = pool.map(lambda row: public_portrait(row, work, args.output, previous), list(eligible.values())[:limit + 3])
            selected = [role for role in available if role][:limit]
            if not selected:
                continue
            seen_ids.update(role["id"] for role in selected)
            works.append({"id": work, "title": title})
            roles.extend(selected)
            print(title, len(selected), flush=True)
    if not roles:
        raise SystemExit("未取得任何公开参考图，保留原来的参考库")
    (args.output / "portraits.json").write_text(json.dumps({
        "source": "Bangumi", "builtAt": datetime.now(timezone.utc).date().isoformat(),
        "works": works, "roles": roles, "portraits": portraits(roles, args.output),
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"{len(works)} 部作品，{len(roles)} 个角色", flush=True)


if __name__ == "__main__":
    main()
