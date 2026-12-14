"""Restore separately authorized resources listed in the open-source edition."""

import argparse
import json
import os
from pathlib import Path
from shutil import copyfileobj
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools.optional_media import FORMATS, MANIFEST, optional_paths, readable_image, scoped_path, write_inventory


def lock_manifest(stream):
    if os.name == "nt":
        from msvcrt import LK_LOCK, locking
        locking(stream.fileno(), LK_LOCK, 1)
    else:
        from fcntl import LOCK_EX, flock
        flock(stream, LOCK_EX)


def copy_asset(source, target, extension):
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        output = target.open("xb")
    except FileExistsError:
        return False
    try:
        with output, source.open("rb") as stream:
            copyfileobj(stream, output)
        valid = extension not in FORMATS or readable_image(target, extension)
    except BaseException:
        target.unlink(missing_ok=True)
        raise
    if not valid:
        target.unlink()
    return valid


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="local directory containing your authorized assets at the listed paths")
    args = parser.parse_args()
    source_root = args.source.resolve(strict=True)
    if not source_root.is_dir() or source_root == ROOT:
        parser.error("请使用单独的素材目录。")
    added = 0
    skipped = 0
    with (ROOT / MANIFEST).open("r+b") as manifest:
        # Serialize copies and their shared inventory update. Closing the manifest releases the lock.
        lock_manifest(manifest)
        paths = optional_paths(json.load(manifest).get("files"))
        try:
            for relative in paths:
                source = scoped_path(source_root, relative)
                target = scoped_path(ROOT, relative)
                if not source.is_file() or target.exists():
                    continue
                if copy_asset(source, target, relative.suffix.lower()):
                    added += 1
                else:
                    skipped += 1
        finally:
            write_inventory(ROOT, paths)
    print(f"已补充 {added} 项素材。刷新网页即可查看。")
    if skipped:
        print(f"有 {skipped} 项图片无法读取，请核对文件格式。")


if __name__ == "__main__":
    main()
