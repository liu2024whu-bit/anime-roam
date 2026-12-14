"""Install the pinned CCIP weights and build the local public-role index."""
from hashlib import sha256
import argparse
from base64 import b64decode, b64encode
import json
import os
from pathlib import Path
import re
from shutil import copyfile
import sys
from urllib.request import Request, urlopen

PROJECT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT))
from backend import character_similarity as similarity


def download(destination, size, expected):
    if similarity.verified(destination):
        return
    digest = sha256()
    total = 0
    part = destination.with_suffix(f".{os.getpid()}.part")
    try:
        request = Request(similarity.MODEL_URL + destination.name, headers={"User-Agent": "AnimeRoam/2.0"})
        with urlopen(request, timeout=45) as response, part.open("wb") as output:
            for block in iter(lambda: response.read(1024 * 1024), b""):
                total += len(block)
                if total > size:
                    raise ValueError("公开模型文件大小不符")
                digest.update(block)
                output.write(block)
        if total != size or digest.hexdigest() != expected:
            raise ValueError("公开模型校验失败")
        part.replace(destination)
    finally:
        part.unlink(missing_ok=True)


def build_vectors(frames, ids, model):
    vectors = []
    size = similarity.FRAME_SIZE
    for count, key in enumerate(ids, 1):
        image = model.Image.frombytes("RGBA", (size, size), (frames / f"{key}.rgba").read_bytes())
        vectors.append(model.vector(image))
        if count % 32 == 0 or count == len(ids):
            print(f"已整理 {count}/{len(ids)} 张参考图", flush=True)
    return model.np.stack(vectors)


def save_index(path, atlas, ids, vectors, np):
    temporary = path.with_suffix(f".{os.getpid()}.npz")
    try:
        np.savez(temporary, sprite=similarity.portrait_identity(atlas), ids=ids, vectors=vectors)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def build_index(frames, model):
    atlas, ids = similarity.read_atlas()
    metadata, image_ids = similarity.read_atlas(frames / "portraits.json")
    if similarity.portrait_identity(metadata) != similarity.portrait_identity(atlas) or image_ids != ids:
        raise ValueError("参考库与原图不对应，请先重新构建参考库")
    save_index(similarity.INDEX, atlas, ids, build_vectors(frames, ids, model), model.np)


def extend_atlas(frames, output, model):
    atlas, ids = similarity.read_atlas()
    batch, new_ids = similarity.read_atlas(frames / "references.json")
    previous_works = {work["id"] for work in atlas["works"]}
    if (set(ids).intersection(new_ids) or any(work["id"] in previous_works for work in batch["works"]) or
            len(ids) + len(new_ids) > 2000 or len(atlas["works"]) + len(batch["works"]) > 500):
        raise ValueError("参考名录有重复的角色或作品，或超出当前容量")
    for key in ("version", "profile", "dimensions"):
        if atlas[key] != batch[key]:
            raise ValueError("新旧参考库使用的图像特征不同")

    parts, images = [], []
    for manifest, directory in ((atlas, similarity.ATLAS.parent), (batch, frames)):
        vectors = b64decode(manifest["vectors"], validate=True)
        sheets = similarity.portrait_sheets(manifest)
        count = len(manifest["roles"])
        if len(vectors) != manifest["dimensions"] * count or sum(sheet["count"] for sheet in sheets) != count:
            raise ValueError("参考图或特征数量与角色名录不一致")
        parts.append(vectors)
        for sheet in sheets:
            file = sheet["file"]
            if not re.fullmatch(r"reference-portraits-[0-9a-f]{12}\.webp", file):
                raise ValueError("无效的参考图文件名")
            image = directory / file
            if file != "reference-portraits-" + sha256(image.read_bytes()).hexdigest()[:12] + ".webp":
                raise ValueError("参考图文件校验失败")
            images.append(image)

    local_vectors = model.np.concatenate((
        similarity.read_index(similarity.INDEX, atlas, ids, model.np), build_vectors(frames, new_ids, model),
    ))
    atlas.update(
        builtAt=batch["builtAt"], works=atlas["works"] + batch["works"], roles=atlas["roles"] + batch["roles"],
        portraits=similarity.portrait_sheets(atlas) + similarity.portrait_sheets(batch),
        vectors=b64encode(b"".join(parts)).decode("ascii"),
    )
    output.mkdir(parents=True, exist_ok=True)
    for image in images:
        destination = output / image.name
        if image.resolve() != destination.resolve():
            copyfile(image, destination)
    save_index(output / similarity.INDEX.name, atlas, ids + new_ids, local_vectors, model.np)
    (output / similarity.ATLAS.name).write_text(json.dumps(atlas, ensure_ascii=False) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_mutually_exclusive_group()
    actions.add_argument("--build-index", type=Path, metavar="FRAME_FOLDER")
    actions.add_argument("--stage-extension", type=Path, metavar="FRAME_FOLDER",
                         help="index a new batch without re-reading previously indexed originals")
    parser.add_argument("--output", type=Path, default=PROJECT / ".work" / "character-atlas-release",
                        help="directory for the staged reference library and its indexes")
    args = parser.parse_args()
    if args.stage_extension is not None:
        extend_atlas(args.stage_extension, args.output, similarity.ImageModel())
        return
    directory = similarity.MODEL_DIR
    directory.mkdir(parents=True, exist_ok=True)
    for name, (size, digest) in similarity.WEIGHTS.items():
        print(f"准备 {name}", flush=True)
        download(directory / name, size, digest)
    if args.build_index is not None:
        build_index(args.build_index, similarity.ImageModel())
    similarity._load()
    if not similarity.PORTABLE_PYTHON.is_file():
        (directory / "python-path.txt").write_text(str(Path(sys.executable).resolve()), encoding="utf-8")
    print("本机动漫图像比对已就绪", flush=True)


if __name__ == "__main__":
    main()
