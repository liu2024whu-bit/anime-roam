"""Restore separately authorized resources listed in the open-source edition."""

import argparse
import json
from pathlib import Path
from shutil import copyfile


ROOT = Path(__file__).resolve().parents[1]
ASSET_FOLDERS = (
    "assets/game/", "assets/media/", "insights/character-recognition/data/", "insights/remote-sensing/data/",
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="local directory containing your authorized assets at the listed paths")
    args = parser.parse_args()
    source_root = args.source.resolve(strict=True)
    if not source_root.is_dir() or source_root == ROOT:
        parser.error("请使用单独的素材目录。")
    manifest = json.loads((ROOT / "assets" / "optional-resources.json").read_text(encoding="utf-8"))
    added = 0
    for item in manifest["files"]:
        relative = Path(item)
        if not relative.as_posix().startswith(ASSET_FOLDERS) or any(part.startswith(".") for part in relative.parts):
            raise ValueError("素材清单含有不支持的目录。")
        source = (source_root / relative).resolve()
        target = (ROOT / relative).resolve()
        if not source.is_relative_to(source_root) or not target.is_relative_to(ROOT):
            raise ValueError("素材路径超出选中的目录。")
        if not source.is_file() or target.exists():
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        copyfile(source, target)
        added += 1
    print(f"已补充 {added} 项素材。")


if __name__ == "__main__":
    main()
