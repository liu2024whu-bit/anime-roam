"""Compare browser-sized character models on fixed known and unfamiliar examples."""

import argparse
import json
from pathlib import Path

import torch
from torch.nn import functional as F

from export_models import encode_model, write_atomic
from models import MODELS
from train import PROJECT, fit
from train_characters import (
    CANDIDATES, DEFAULT_DATASET, SIZE, augment_character, load_characters, write_web_model,
)

REFINEMENT = Path(__file__).with_name("character_refinement.json")
UNLISTED = "unlisted"
# All variants use the same validation images for selection. The test images are
# only scored after choosing the model and its operating thresholds.
VARIANTS = {
    "expanded-cnn": ("cnn", False, False),
    "augmented-cnn": ("cnn", True, False),
    "augmented-resnet": ("resnet", True, False),
    "open-cnn": ("cnn", True, True),
    "open-resnet": ("resnet", True, True),
}


def dataset(extra_roles=()):
    roles = json.loads(DEFAULT_DATASET.read_text(encoding="utf-8"))["characters"]
    refinement = json.loads(REFINEMENT.read_text(encoding="utf-8"))
    legacy_tests = {row[0] for role in roles for row in role["images"]["test"]}
    for role in roles:
        for part, images in refinement["additions"].get(role["id"], {}).items():
            role["images"][part].extend(images)
    additions = [role for role in refinement.get("additionalCharacters", []) if role["id"] in extra_roles]
    if set(extra_roles) != {role["id"] for role in additions}:
        raise ValueError("Unknown supplemental character in the refinement dataset")
    assigned = {row[0] for role in additions for images in role["images"].values() for row in images}
    background = {
        key: [row for row in rows if row[0] not in assigned]
        for key, rows in refinement["unlisted"].items()
    }
    roles.extend(additions)
    roles.append({"id": UNLISTED, "images": background})
    return roles, legacy_tests


def augment_screenshot(frame):
    frame = augment_character(frame)
    batch = len(frame)
    angle = (torch.rand(batch) - .5) * .34
    zoom = .88 + .32 * torch.rand(batch)
    matrix = torch.zeros(batch, 2, 3)
    matrix[:, 0, 0] = matrix[:, 1, 1] = angle.cos() * zoom
    skew = angle.sin() * zoom
    matrix[:, 1, 0] = skew
    matrix[:, 0, 1] = -skew
    grid = F.affine_grid(matrix, frame.shape, align_corners=False)
    frame = F.grid_sample(frame, grid, padding_mode="border", align_corners=False)
    shape = frame.shape[-2:]
    low = tuple(round(side * .56) for side in shape)
    softened = F.interpolate(F.interpolate(frame, low, mode="area"), shape, mode="bilinear", align_corners=False)
    frame = torch.where(torch.rand(batch, 1, 1, 1) < .28, softened, frame)
    contrast = .76 + .46 * torch.rand(batch, 1, 1, 1)
    brightness = (torch.rand(batch, 1, 1, 1) - .5) * .17
    return ((frame - .5) * contrast + .5 + brightness).clamp(0, 1)


def scores(architecture, checkpoint, frames, indices):
    model = MODELS[architecture](len(checkpoint["classes"])).eval()
    model.load_state_dict(checkpoint["state"])
    mean = torch.tensor(checkpoint["mean"]).view(1, 3, 1, 1)
    std = torch.tensor(checkpoint["std"]).view(1, 3, 1, 1)
    with torch.inference_mode():
        probabilities = model((frames[indices] - mean) / std).softmax(1)
    best, labels = probabilities.topk(2, dim=1)
    return labels[:, 0], best[:, 0], best[:, 0] - best[:, 1]


def measure(prediction, truth, unlisted, thresholds):
    labels, score, gap = prediction
    known = truth != unlisted
    hit = labels == truth
    accepted = (labels != unlisted) & (score >= thresholds["score"]) & (gap >= thresholds["gap"])
    return {
        "known": int(known.sum()),
        "top1": int((known & hit).sum()),
        "confirmed": int((known & hit & accepted).sum()),
        "wrong": int((known & ~hit & accepted).sum()),
        "unfamiliar": int((~known).sum()),
        "rejected": int((~known & ~accepted).sum()),
    }


def utility(result):
    known = (result["confirmed"] - .65 * result["wrong"]) / result["known"]
    unfamiliar = result["rejected"] / result["unfamiliar"]
    return known + .55 * unfamiliar


def select_thresholds(prediction, truth, unlisted, reject_floor=0):
    choices = ({"score": score, "gap": gap}
               for score in (.45, .50, .55, .60, .65, .70, .75, .80, .85, .90)
               for gap in (.08, .14, .20, .28))
    return max(
        ((thresholds, measure(prediction, truth, unlisted, thresholds)) for thresholds in choices),
        key=lambda item: (item[1]["rejected"] >= reject_floor * item[1]["unfamiliar"],
                          utility(item[1]), item[1]["confirmed"], item[0]["score"], item[0]["gap"]),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, default=CANDIDATES / "character-cnn.pth")
    parser.add_argument("--output", type=Path, default=PROJECT / ".work" / "character-study")
    parser.add_argument("--epochs", type=int, default=50)
    parser.add_argument("--batch-size", type=int, default=12)
    parser.add_argument("--seed", type=int, default=2026)
    parser.add_argument("--variants", nargs="+", choices=VARIANTS, default=list(VARIANTS))
    args = parser.parse_args()
    if min(args.epochs, args.batch_size) < 2:
        parser.error("Use at least two epochs and a batch size of at least two")
    torch.set_num_threads(6)
    torch.set_num_interop_threads(1)
    roles, legacy_tests = dataset()
    ids = [role["id"] for role in roles]
    unlisted = ids.index(UNLISTED)
    pixels, labels, split, held_out = load_characters(roles)
    frames = torch.from_numpy(pixels).permute(0, 3, 1, 2).float().div_(255)
    labels = torch.tensor(labels)
    split = {key: torch.tensor(indices) for key, indices in split.items()}
    known_split = {key: indices[labels[indices] != unlisted] for key, indices in split.items()}
    if any(len(indices) == 0 for indices in known_split.values()):
        parser.error("Each split needs known examples")
    baseline = torch.load(args.baseline, map_location="cpu", weights_only=True)
    if baseline["classes"] != ids[:-1]:
        parser.error("Baseline class order does not agree with the dataset")
    baseline_thresholds = {"score": .58, "gap": .10}
    validation = split["validation"]
    rows = {
        "baseline": measure(scores("cnn", baseline, frames, validation), labels[validation],
                            unlisted, baseline_thresholds),
    }
    print(f"Baseline validation {rows['baseline']}", flush=True)
    best = None
    for name in args.variants:
        architecture, strong, open_set = VARIANTS[name]
        trained = split if open_set else known_split
        classes = ids if open_set else ids[:-1]
        reference = frames[trained["train"]]
        mean = reference.mean(dim=(0, 2, 3), keepdim=True)
        std = reference.std(dim=(0, 2, 3), keepdim=True).clamp_min(.001)
        weights = None
        if strong:
            weights = torch.bincount(labels[trained["train"]], minlength=len(classes)).float().rsqrt()
            weights /= weights.mean()
        print(f"Training {name}", flush=True)
        checkpoint = fit(architecture, classes, frames, labels, trained, mean, std, args,
                         augment_screenshot if strong else augment_character, test=False,
                         class_weights=weights)
        thresholds, result = select_thresholds(
            scores(architecture, checkpoint, frames, validation), labels[validation], unlisted,
        )
        rows[name] = {**result, "thresholds": thresholds, "epoch": checkpoint["metrics"]["bestEpoch"]}
        print(f"{name} validation {rows[name]}", flush=True)
        selection = (utility(result), result["confirmed"], result["top1"])
        if best is None or selection > best[0]:
            best = (selection, name, architecture, checkpoint, thresholds)

    _, name, architecture, checkpoint, thresholds = best
    test = split["test"]
    test_truth = labels[test]
    legacy_mask = torch.tensor([filename in legacy_tests for _, filename, _ in held_out])
    assert int(legacy_mask.sum()) == len(legacy_tests)

    def test_report(model, saved, operating_point):
        prediction = scores(model, saved, frames, test)
        legacy = measure(tuple(value[legacy_mask] for value in prediction), test_truth[legacy_mask],
                         unlisted, operating_point)
        return {
            **measure(prediction, test_truth, unlisted, operating_point),
            "legacyKnown": legacy["known"],
            "legacyTop1": legacy["top1"],
            "legacyConfirmed": legacy["confirmed"],
            "legacyWrong": legacy["wrong"],
        }

    report = {
        "selected": name,
        "validation": rows,
        "test": {
            "baseline": test_report("cnn", baseline, baseline_thresholds),
            name: test_report(architecture, checkpoint, thresholds),
        },
    }
    args.output.mkdir(parents=True, exist_ok=True)
    write_atomic(args.output / "comparison.json", json.dumps(report, indent=2).encode("utf-8"))
    print(json.dumps(report["test"]), flush=True)
    metrics = checkpoint["metrics"]
    tested = report["test"][name]
    known_counts = {key: len(indices) for key, indices in known_split.items()}
    pack = encode_model(architecture, checkpoint, SIZE)
    manifest = {
        "size": SIZE,
        "architecture": architecture,
        "classes": [
            {field: role.get(field, "") for field in ("id", "name", "title", "work", "person")}
            for role in roles if role["id"] != UNLISTED
        ],
        "counts": known_counts,
        "testCorrect": tested["top1"],
        "runs": len(args.variants),
        "history": metrics["history"],
        "bestEpoch": metrics["bestEpoch"],
        "validationAccuracy": metrics["validationAccuracy"],
        "thresholds": thresholds,
        "evaluation": tested,
    }
    if UNLISTED in checkpoint["classes"]:
        manifest["rejectId"] = UNLISTED
        manifest["unfamiliarCounts"] = {key: len(indices) - known_counts[key] for key, indices in split.items()}
    demo = [sample for sample in held_out if sample[0] != UNLISTED]
    write_web_model(args.output, pack, manifest, demo)
    torch.save(checkpoint, args.output / "selected.pth")


if __name__ == "__main__":
    main()
