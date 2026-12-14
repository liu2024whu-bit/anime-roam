"""Write the browser's optional image inventory from installed media."""

from pathlib import Path, PurePosixPath
from tempfile import NamedTemporaryFile
import json


MANIFEST = "assets/optional-resources.json"
INVENTORY = "assets/optional-media.js"
FORMATS = {".jpg": "JPEG", ".jpeg": "JPEG", ".png": "PNG", ".webp": "WEBP"}
FOLDERS = tuple(map(PurePosixPath, (
    "assets/game", "assets/media", "insights/character-recognition/data", "insights/remote-sensing/data",
)))


def optional_paths(entries):
    if not isinstance(entries, list) or not all(isinstance(entry, str) for entry in entries):
        raise ValueError("素材清单格式有误。")
    paths = set()
    for entry in entries:
        path = PurePosixPath(entry.replace("\\", "/"))
        if (not any(folder in path.parents for folder in FOLDERS)
                or any(part.startswith(".") or any(char in part for char in ':<>"|?*\x00') for part in path.parts)):
            raise ValueError("素材清单含有不支持的目录或文件名。")
        paths.add(path)
    return sorted(paths)


def scoped_path(root, relative):
    path = root.joinpath(*relative.parts).resolve()
    if not path.is_relative_to(root):
        raise ValueError("素材路径超出选中的目录。")
    return path


def readable_image(path, suffix):
    try:
        from PIL import Image
    except ImportError as error:
        raise RuntimeError("校验图片需要 Pillow。Windows 用户可用便携包的导入命令。") from error
    try:
        with Image.open(path) as image:
            if image.format != FORMATS[suffix]:
                return False
            image.load()
    except (OSError, ValueError, Image.DecompressionBombError):
        return False
    return True


def write_inventory(root, paths):
    images = [path for path in paths if path.suffix.lower() in FORMATS]
    available = []
    for relative in images:
        path = scoped_path(root, relative)
        if path.is_file() and readable_image(path, relative.suffix.lower()):
            available.append(relative.as_posix())
    payload = {"files": [path.as_posix() for path in images], "available": available}
    if (root / "data/character-index.json").is_file():
        folder = root / "insights/character-recognition/data"
        payload["importCharacterModel"] = not all(
            (folder / name).is_file() for name in ("manifest.json", "web_characters.js")
        )
    contents = ("window.RoamOptionalMedia = " + json.dumps(payload, separators=(",", ":")) + ";\n").encode("utf-8")
    destination = scoped_path(root, PurePosixPath(INVENTORY))
    if destination.is_file() and destination.read_bytes() == contents:
        return
    stream = NamedTemporaryFile(dir=destination.parent, prefix=".optional-media-", delete=False)
    temporary = Path(stream.name)
    try:
        with stream:
            stream.write(contents)
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)
