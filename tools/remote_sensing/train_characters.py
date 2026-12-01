"""Train and export a separate CNN for the site's featured animation characters."""

import argparse
import hashlib
import json
import re
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageOps
from torch.nn import functional as F

from export_models import encode_model, write_atomic
from models import CNN
from train import PROJECT, evaluate, fit

SIZE = 64
MEDIA = PROJECT / "assets" / "media"
CANDIDATES = PROJECT / ".work" / "character-samples"
OUTPUT = PROJECT / "insights" / "character-recognition" / "data"
DEFAULT_DATASET = Path(__file__).with_name("character_dataset.json")
ROLE_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9-]{0,63}")


def sources():
    links = {}
    for filename in ("SOURCES.json", "character-sources.json", "character-story-sources.json"):
        rows = json.loads((MEDIA / filename).read_text(encoding="utf-8"))
        if isinstance(rows, list):
            for row in rows:
                url = row.get("page") or row.get("source") or row.get("url")
                name = row.get("file") or row.get("name")
                if name and isinstance(url, str) and url.startswith("https://"):
                    links[name] = url
    candidates = CANDIDATES / "sources.json"
    if candidates.is_file():
        for row in json.loads(candidates.read_text(encoding="utf-8")):
            links[row["file"]] = row["source"]
    return links


def load_characters(roles, sample_dir=None, include_examples=True, *, size=SIZE):
    frames, labels, held_out = [], [], []
    split = {key: [] for key in ("train", "validation", "test")}
    used = set()
    for index, role in enumerate(roles):
        key, role_images = role["id"], role.get("images")
        if not isinstance(role_images, dict):
            raise ValueError(f"{key} needs train, validation and test images")
        for label in split:
            images = role_images.get(label)
            if not isinstance(images, list) or not images:
                raise ValueError(f'{key} requires an image in the {label} split')
            for sample in images:
                if not isinstance(sample, list) or len(sample) != 2:
                    raise ValueError(f"{key} needs a filename and crop per image")
                filename, box = sample
                if not isinstance(filename, str) or not filename or Path(filename).name != filename or Path(filename).anchor:
                    raise ValueError('Use a sample filename, without directories')
                if (not isinstance(box, list) or len(box) != 4
                        or not all(type(value) in (int, float) for value in box)
                        or not (0 <= box[0] < box[2] <= 1 and 0 <= box[1] < box[3] <= 1)):
                    raise ValueError(f'{key} has an invalid crop in the {label} split')
                path = (sample_dir or MEDIA) / filename
                if sample_dir is None and not path.is_file():
                    path = CANDIDATES / filename
                    if not path.is_file():
                        path = next((p for p in CANDIDATES.glob(path.stem + '.*')
                                     if p.suffix.lower() in ('.jpg', '.png')), path)
                with Image.open(path) as original:
                    rgba = original.convert("RGBA")
                    digest = hashlib.sha256(rgba.tobytes()).digest()
                    if digest in used:
                        raise ValueError("A picture is repeated across the dataset: " + filename)
                    used.add(digest)
                    bounds = tuple(round(factor * rgba.size[i % 2]) for i, factor in enumerate(box))
                    if bounds[2] <= bounds[0] or bounds[3] <= bounds[1]:
                        raise ValueError(f'{key} has an empty crop in the {label} split')
                    cut = rgba.crop(bounds)
                    background = Image.new("RGBA", cut.size, "#e9e7e2")
                    background.alpha_composite(cut)
                    portrait = ImageOps.fit(background.convert("RGB"), (320, 320))
                split[label].append(len(frames))
                frames.append(np.asarray(portrait.resize((size, size), Image.Resampling.BILINEAR)))
                labels.append(index)
                if include_examples and label == "test":
                    held_out.append((key, path.name, portrait))
    return np.stack(frames), labels, split, held_out


def augment_character(frame):
    length = len(frame)
    device = frame.device
    frame = torch.where(torch.rand((length, 1, 1, 1), device=device) < .5, frame.flip((3,)), frame)
    shift = (torch.rand((length, 2), device=device) - .5) * .18
    scale = .79 + torch.rand(length, device=device) * .26
    transform = torch.zeros((length, 2, 3), device=device)
    transform[:, 0, 0] = transform[:, 1, 1] = scale
    transform[:, :, 2] = shift
    grid = F.affine_grid(transform, frame.shape, align_corners=False)
    frame = F.grid_sample(frame, grid, padding_mode="border", align_corners=False)
    gain = .86 + .28 * torch.rand((length, 3, 1, 1), device=device)
    return (frame * gain).clamp(0, 1)


def write_web_model(output, pack, manifest, held_out):
    output.mkdir(parents=True, exist_ok=True)
    provenance = sources()
    samples = []
    numbers = {}
    for key, original, picture in held_out:
        numbers[key] = numbers.get(key, 0) + 1
        filename = f"{key}.jpg" if numbers[key] == 1 else f"{key}-{numbers[key]}.jpg"
        picture.save(output / filename, quality=91)
        samples.append({"class": key, "file": filename, "source": provenance.get(original)})
    write_atomic(output / "web_characters.js", (
        "/* Generated character model weights. */\nself.landCoverPack = "
        + json.dumps(pack, separators=(",", ":")) + ";\n"
    ).encode("utf-8"))
    write_atomic(output / "manifest.json", json.dumps(
        {**manifest, "samples": samples}, ensure_ascii=False, indent=2,
    ).encode("utf-8"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    parser.add_argument("--samples", type=Path, help="Directory containing the named sample images")
    parser.add_argument("--package", type=Path, help="Write an importable JSON package without replacing the site model")
    parser.add_argument("--epochs", type=int, default=75)
    parser.add_argument("--seed", type=int, default=2026)
    parser.add_argument("--batch-size", type=int, default=12)
    parser.add_argument("--runs", type=int, default=3)
    args = parser.parse_args()
    if min(args.runs, args.epochs, args.batch_size) < 1:
        parser.error("runs, epochs and batch size must be positive")
    try:
        document = json.loads(args.dataset.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        parser.error("The dataset must be a readable JSON file")
    roles = document.get("characters") if isinstance(document, dict) else None
    if not isinstance(roles, list) or any(not isinstance(role, dict) for role in roles):
        parser.error("The dataset needs a characters list")
    classes = [role.get("id") for role in roles]
    if not 2 <= len(classes) <= 64 or any(not isinstance(key, str) or not ROLE_ID.fullmatch(key) for key in classes) or len(set(classes)) != len(classes):
        parser.error("Use 2 to 64 distinct character IDs containing letters, numbers or hyphens")
    if any(not isinstance(role.get("name"), str) or not role["name"].strip() for role in roles):
        parser.error("Every character needs a display name")
    if args.samples and not args.samples.is_dir():
        parser.error("The sample directory does not exist")
    torch.set_num_threads(6)
    torch.set_num_interop_threads(1)
    try:
        pixels, labels, split, held_out = load_characters(roles, args.samples, include_examples=args.package is None)
    except ValueError as error:
        parser.error(str(error))
    except OSError:
        parser.error("Could not open a sample image. Check the image directory and filenames")
    print(f"Characters {len(classes)}, split { {key: len(value) for key, value in split.items()} }", flush=True)
    frames = torch.from_numpy(pixels).permute(0, 3, 1, 2).to(dtype=torch.float32) / 255
    labels = torch.tensor(labels)
    split = {key: torch.tensor(indices) for key, indices in split.items()}
    reference = frames[split["train"]]
    mean = reference.mean(dim=(0, 2, 3), keepdim=True)
    std = reference.std(dim=(0, 2, 3), keepdim=True).clamp_min(.001)
    best, checkpoint = (-1, 0.0), None
    seed = args.seed
    for attempt in range(args.runs):
        args.seed = seed + attempt
        candidate = fit(
            "cnn", classes, frames, labels, split, mean, std, args,
            augment_character, test=False,
        )
        metrics = candidate["metrics"]
        score = (metrics["validationAccuracy"], -metrics["validationLoss"])
        print(f"Run {attempt + 1}: validation {score[0]:.1%}", flush=True)
        if score > best:
            best, checkpoint = score, candidate
    model = CNN(len(classes))
    model.load_state_dict(checkpoint["state"])
    tested = evaluate(model, frames, labels, split["test"], mean, std, args.batch_size)
    checkpoint["metrics"]["testCorrect"] = tested["correct"]
    print(f"Independent test {tested['correct']}/{len(split['test'])}", flush=True)
    pack = encode_model("cnn", checkpoint, SIZE)
    role_labels = [{field: role.get(field, "") for field in ("id", "name", "title", "work", "person")} for role in roles]
    counts = {key: len(value) for key, value in split.items()}
    if args.package:
        package = {
            "format": "roam-character-cnn-v1",
            "classes": role_labels,
            "model": pack,
            "metrics": {"counts": counts, "testCorrect": tested["correct"],
                        "validationAccuracy": checkpoint["metrics"]["validationAccuracy"]},
        }
        args.package.parent.mkdir(parents=True, exist_ok=True)
        write_atomic(args.package, json.dumps(package, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        return
    CANDIDATES.mkdir(parents=True, exist_ok=True)
    path = CANDIDATES / "character-cnn.pth"
    torch.save(checkpoint, path)
    payload = {
        "size": SIZE,
        "classes": role_labels,
        "counts": counts,
        "testCorrect": checkpoint["metrics"]["testCorrect"],
        "runs": args.runs,
        "history": checkpoint["metrics"]["history"],
        "bestEpoch": checkpoint["metrics"]["bestEpoch"],
        "validationAccuracy": checkpoint["metrics"]["validationAccuracy"],
    }
    write_web_model(OUTPUT, pack, payload, held_out)


if __name__ == "__main__":
    main()
