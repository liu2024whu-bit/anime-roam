"""Install the pinned CCIP weights and build the local public-role index."""
from hashlib import sha256
import argparse
import json
import os
from pathlib import Path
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


def build_index(frames, model):
    atlas, ids = similarity.read_atlas()
    metadata = json.loads((frames / "portraits.json").read_text(encoding="utf-8"))
    if metadata["portraits"]["file"] != atlas["portraits"]["file"]:
        raise ValueError("参考库与原图不对应，请先重新构建参考库")
    vectors = []
    size = similarity.FRAME_SIZE
    for count, key in enumerate(ids, 1):
        image = model.Image.frombytes("RGBA", (size, size), (frames / f"{key}.rgba").read_bytes())
        vectors.append(model.vector(image))
        if count % 32 == 0 or count == len(ids):
            print(f"已整理 {count}/{len(ids)} 张参考图", flush=True)
    temporary = similarity.INDEX.with_suffix(f".{os.getpid()}.npz")
    try:
        model.np.savez(temporary, sprite=atlas["portraits"]["file"], ids=ids, vectors=model.np.stack(vectors))
        temporary.replace(similarity.INDEX)
    finally:
        temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build-index", type=Path, metavar="FRAME_FOLDER")
    args = parser.parse_args()
    directory = similarity.MODEL_DIR
    directory.mkdir(parents=True, exist_ok=True)
    for name, (size, digest) in similarity.WEIGHTS.items():
        print(f"准备 {name}", flush=True)
        download(directory / name, size, digest)
    if args.build_index is not None:
        build_index(args.build_index, similarity.ImageModel())
    similarity._load()
    (directory / "python-path.txt").write_text(str(Path(sys.executable).resolve()), encoding="utf-8")
    print("本机动漫图像比对已就绪", flush=True)


if __name__ == "__main__":
    main()
