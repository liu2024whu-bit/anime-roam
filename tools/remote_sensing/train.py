"""Train the three land-use models on one disjoint, stratified dataset split."""

import argparse
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

import numpy as np
import torch
from PIL import Image
from torch.nn import functional as F

from models import MODELS, SIZE

PROJECT = Path(__file__).resolve().parents[2]
DEFAULT_ARCHIVE = PROJECT.parent / "4_GeoAI影像分类.zip"
RESULTS = PROJECT / ".work" / "remote-sensing"
SAMPLE_CLASSES = (
    "baseballdiamond", "buildings", "forest", "intersection",
    "parkinglot", "river", "airplane", "mediumresidential",
)


def read_dataset(archive, seed, size=SIZE):
    rng = np.random.default_rng(seed)
    with ZipFile(archive) as source:
        names = sorted(
            name for name in source.namelist()
            if "/UCMerced_LandUse/" in name and name.lower().endswith(".tif")
        )
        classes = sorted({PurePosixPath(name).parent.name for name in names})
        if len(names) != 2100 or len(classes) != 21:
            raise ValueError("Expected the 21-class UC Merced Land Use dataset")

        pictures, labels, unique_names = [], [], []
        split = {key: [] for key in ("train", "validation", "test")}
        checked = {}
        for label, category in enumerate(classes):
            group = [name for name in names if PurePosixPath(name).parent.name == category]
            if len(group) != 100:
                raise ValueError(f"Expected 100 images for {category}")
            offset = len(pictures)
            for name in group:
                with Image.open(io.BytesIO(source.read(name))) as picture:
                    rgb = picture.convert("RGB")
                    digest = hashlib.sha256(rgb.tobytes()).digest()
                    if digest in checked and checked[digest] != label:
                        raise ValueError(f"Conflicting labels for identical image pixels in {category}")
                    if digest in checked:
                        continue
                    checked[digest] = label
                    pictures.append(np.asarray(rgb.resize((size, size), Image.Resampling.BILINEAR)))
                    labels.append(label)
                    unique_names.append(name)
            count = len(pictures) - offset
            holdout = round(count / 10)
            indices = rng.permutation(count) + offset
            split["train"].extend(indices[:-2 * holdout].tolist())
            split["validation"].extend(indices[-2 * holdout:-holdout].tolist())
            split["test"].extend(indices[-holdout:].tolist())

    # Labels are grouped in the same sorted order as the paths above.
    assert len({index for indices in split.values() for index in indices}) == len(unique_names)
    return np.stack(pictures), labels, classes, unique_names, split


def augment(images):
    shape = (len(images), 1, 1, 1)
    device = images.device
    images = torch.where(torch.rand(shape, device=device) < 0.5, images.flip((3,)), images)
    images = torch.where(torch.rand(shape, device=device) < 0.5, images.flip((2,)), images)
    images = torch.where(torch.rand(shape, device=device) < 0.5, images.transpose(2, 3), images)
    gain = 0.85 + torch.rand((len(images), 3, 1, 1), device=device) * 0.30
    shift = (torch.rand(shape, device=device) - 0.5) * 0.12
    return (images * gain + shift).clamp(0, 1)


def evaluate(model, images, labels, indices, mean, std, batch_size):
    model.eval()
    loss = hits = 0
    with torch.inference_mode():
        for batch in indices.split(batch_size):
            logits = model((images[batch] - mean) / std)
            loss += F.cross_entropy(logits, labels[batch], reduction="sum").item()
            hits += (logits.argmax(1) == labels[batch]).sum().item()
    return {"accuracy": hits / len(indices), "loss": loss / len(indices), "correct": hits}


def fit(name, classes, images, labels, split, mean, std, options, augmentation=augment, test=True, class_weights=None):
    torch.manual_seed(options.seed)
    model = MODELS[name](len(classes)).to(images.device)
    if name != "transformer":
        model.to(memory_format=torch.channels_last)
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.0018, weight_decay=0.01)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, options.epochs)
    best_score, best_state = (-1, 0), None
    history = []

    for epoch in range(1, options.epochs + 1):
        model.train()
        order = torch.randperm(len(split["train"]), device=images.device)
        loss_total = correct = 0
        for batch in split["train"][order].split(options.batch_size):
            pixels = (augmentation(images[batch]) - mean) / std
            if name != "transformer":
                pixels = pixels.contiguous(memory_format=torch.channels_last)
            optimizer.zero_grad(set_to_none=True)
            logits = model(pixels)
            loss = F.cross_entropy(logits, labels[batch], weight=class_weights, label_smoothing=0.04)
            loss.backward()
            optimizer.step()
            loss_total += loss.item() * len(batch)
            correct += (logits.argmax(1) == labels[batch]).sum().item()
        scheduler.step()

        validation = evaluate(model, images, labels, split["validation"], mean, std, options.batch_size)
        train_count = len(split["train"])
        history.append({
            "epoch": epoch,
            "trainAccuracy": round(correct / train_count, 5),
            "trainLoss": round(loss_total / train_count, 5),
            "validationAccuracy": round(validation["accuracy"], 5),
            "validationLoss": round(validation["loss"], 5),
        })
        score = (validation["accuracy"], -validation["loss"])
        if score > best_score:
            best_score = score
            best_epoch = epoch
            best_state = {key: value.detach().cpu().clone() for key, value in model.state_dict().items()}
        if epoch in (1, options.epochs) or epoch % 5 == 0:
            print(f"{name:11s} {epoch:2d}/{options.epochs}  val {validation['accuracy']:.1%}", flush=True)

    model.load_state_dict(best_state)
    result = {
        "state": best_state,
        "classes": classes,
        "mean": mean.flatten().tolist(),
        "std": std.flatten().tolist(),
        "metrics": {
            "bestEpoch": best_epoch,
            "validationAccuracy": best_score[0],
            "validationLoss": -best_score[1],
            "history": history,
        },
    }
    if test:
        tested = evaluate(model, images, labels, split["test"], mean, std, options.batch_size)
        result["metrics"]["testAccuracy"] = tested["accuracy"]
        result["metrics"]["testCorrect"] = tested["correct"]
        print(f"{name:11s} held-out test {tested['accuracy']:.1%} (epoch {best_epoch})", flush=True)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, default=DEFAULT_ARCHIVE)
    parser.add_argument("--out", type=Path, default=RESULTS)
    parser.add_argument("--epochs", type=int, default=30)
    parser.add_argument("--batch-size", type=int, default=64)
    parser.add_argument("--threads", type=int, default=8)
    parser.add_argument("--seed", type=int, default=2026)
    opt = parser.parse_args()
    if min(opt.epochs, opt.batch_size, opt.threads) < 1:
        parser.error("epochs, batch-size and threads must be positive")

    torch.set_num_threads(opt.threads)
    torch.set_num_interop_threads(1)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Reading UC Merced, training on {device}", flush=True)
    pixels, labels, classes, names, split = read_dataset(opt.archive, opt.seed)
    opt.out.mkdir(parents=True, exist_ok=True)
    rows = {key: [names[i] for i in indices] for key, indices in split.items()}
    (opt.out / "split.json").write_text(json.dumps(rows, indent=2), encoding="utf-8")
    test_samples = []
    for category in SAMPLE_CLASSES:
        index = next(i for i in split["test"] if classes[labels[i]] == category)
        test_samples.append({"class": category, "member": names[index]})
    dataset = {
        "archive": str(opt.archive.resolve()),
        "seed": opt.seed,
        "duplicatesRemoved": 2100 - len(names),
        "counts": {key: len(indices) for key, indices in split.items()},
        "samples": test_samples,
    }
    completed = opt.out / "dataset.json"
    completed.unlink(missing_ok=True)
    labels = torch.tensor(labels, device=device)
    images = torch.from_numpy(pixels).permute(0, 3, 1, 2).to(device=device, dtype=torch.float32) / 255
    split = {key: torch.tensor(value, device=device) for key, value in split.items()}
    training = images[split["train"]]
    mean = training.mean(dim=(0, 2, 3), keepdim=True)
    std = training.std(dim=(0, 2, 3), keepdim=True).clamp_min(0.001)
    del training
    print(f"Split {dataset['counts']}", flush=True)
    for name in MODELS:
        checkpoint = fit(name, classes, images, labels, split, mean, std, opt)
        torch.save(checkpoint, opt.out / f"{name}.pth")
    completed.write_text(json.dumps(dataset, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
