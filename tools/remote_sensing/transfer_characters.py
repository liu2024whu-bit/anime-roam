"""Train a small character classifier on frozen MobileNet V3 image features."""

import argparse
import hashlib
import json
from pathlib import Path

import torch
from torch import nn
from torch.nn import functional as F
from torchvision.models import mobilenet_v3_small
from torchvision.models.mobilenetv3 import InvertedResidual
from torchvision.ops.misc import Conv2dNormActivation, SqueezeExcitation

from compare_characters import UNLISTED, augment_screenshot, dataset, measure, select_thresholds, utility
from export_models import encode_weights, write_atomic
from train import PROJECT
from train_characters import load_characters, write_web_model

SIZE = 128
MEAN = (.485, .456, .406)
STD = (.229, .224, .225)
WEIGHT_HASH = "047dcff4addef86ea5bc2eff13c9614dc11f47ab1160d0a71a25e7db994f4e1f"
FEATURES = {"early": (8,), "late": (12,), "combined": (8, 12)}
FOLDS = 4
AUGMENTATIONS = 8


def backbone(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != WEIGHT_HASH:
        raise ValueError("Expected the official MobileNet V3 Small ImageNet weights")
    model = mobilenet_v3_small()
    model.load_state_dict(torch.load(path, map_location="cpu", weights_only=True))
    return model.features.eval()


def extract(model, pictures):
    mean = torch.tensor(MEAN).view(1, 3, 1, 1)
    std = torch.tensor(STD).view(1, 3, 1, 1)
    values = {layer: [] for layer in (8, 12)}
    with torch.no_grad():
        for batch in pictures.split(24):
            frame = ((batch - mean) / std).contiguous(memory_format=torch.channels_last)
            for layer, block in enumerate(model):
                frame = block(frame)
                if layer in values:
                    feature = F.adaptive_avg_pool2d(frame, (2, 2)).flatten(1)
                    values[layer].append(F.normalize(feature))
    return {layer: torch.cat(rows) for layer, rows in values.items()}


def joined(values, layers):
    return torch.cat([values[layer] for layer in layers], dim=1)


def learn(features, labels, count):
    torch.manual_seed(2026)
    head = nn.Linear(features.shape[1], count)
    optimizer = torch.optim.AdamW(head.parameters(), lr=.03, weight_decay=.02)
    weights = torch.bincount(labels, minlength=count).float().rsqrt()
    for _ in range(180):
        optimizer.zero_grad(set_to_none=True)
        loss = F.cross_entropy(head(features), labels, weight=weights, label_smoothing=.025)
        loss.backward()
        optimizer.step()
    return head.eval()


def predictions(head, features, gate=None):
    with torch.no_grad():
        probabilities = head(features).softmax(1)
        if gate is not None:
            known = gate(features).softmax(1)[:, 1:]
            probabilities = torch.cat((probabilities * known, 1 - known), dim=1)
    values, labels = probabilities.topk(2, dim=1)
    return labels[:, 0], values[:, 0], values[:, 0] - values[:, 1]


def fold_assignments(labels, classes):
    rng = torch.Generator().manual_seed(2026)
    folds = torch.empty_like(labels)
    for role in range(classes):
        indices = torch.where(labels == role)[0]
        order = indices[torch.randperm(len(indices), generator=rng)]
        folds[order] = torch.arange(len(indices)) % FOLDS
    return folds


def fit_heads(features, labels, unlisted, mode):
    known = labels != unlisted
    if mode == "open":
        return learn(features, labels, unlisted + 1), None
    head = learn(features[known], labels[known], unlisted)
    gate = learn(features, known.long(), 2) if mode == "gated" else None
    return head, gate


def cross_validate(features, labels, folds, unlisted, mode):
    reference = features[:len(labels)]
    train_labels = labels.repeat(1 + AUGMENTATIONS)
    train_folds = folds.repeat(1 + AUGMENTATIONS)
    result = (torch.zeros_like(labels), torch.zeros(len(labels)), torch.zeros(len(labels)))
    for fold in range(FOLDS):
        train = train_folds != fold
        valid = folds == fold
        head, gate = fit_heads(features[train], train_labels[train], unlisted, mode)
        for target, values in zip(result, predictions(head, reference[valid], gate)):
            target[valid] = values
    return select_thresholds(result, labels, unlisted, reject_floor=.80)


def browser_pack(model, head, feature_layers, gate=None):
    layers, weights = [], []

    def remember(key, module):
        weights.extend(((key + ".weight", module.weight), (key + ".bias", module.bias)))

    for index, layer in enumerate(model[:max(feature_layers) + 1]):
        residual = isinstance(layer, InvertedResidual)
        steps = []
        for step, block in enumerate(layer.block if residual else (layer,)):
            key = f"layer{index}.{step}"
            if isinstance(block, SqueezeExcitation):
                remember(key + ".reduce", block.fc1)
                remember(key + ".expand", block.fc2)
                steps.append({"gate": key})
            elif isinstance(block, Conv2dNormActivation):
                convolution = torch.nn.utils.fuse_conv_bn_eval(block[0], block[1])
                remember(key, convolution)
                activation = "" if len(block) == 2 else type(block[2]).__name__.lower()
                steps.append({"conv": key, "stride": convolution.stride[0],
                              "groups": convolution.groups, "activation": activation})
            else:
                raise ValueError(f"Unsupported feature layer {type(block).__name__}")
        layers.append({"steps": steps, "residual": residual and layer.use_res_connect})
    remember("head", head)
    structure = {"layers": layers, "featureLayers": feature_layers}
    if gate is not None:
        remember("reject", gate)
        structure["selective"] = True
    return encode_weights("mobilenet-v3", SIZE, MEAN, STD, structure, weights, channelwise=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--weights", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=PROJECT / ".work" / "character-transfer")
    parser.add_argument("--add-roles", nargs="*", default=(),
                        help="Supplemental IDs from character_refinement.json")
    args = parser.parse_args()
    torch.set_num_threads(6)
    torch.set_num_interop_threads(1)
    torch.manual_seed(2026)
    roles, legacy_tests = dataset(args.add_roles)
    ids = [role["id"] for role in roles]
    unlisted = ids.index(UNLISTED)
    pixels, labels, split, held_out = load_characters(roles, size=SIZE)
    pictures = torch.from_numpy(pixels).permute(0, 3, 1, 2).float().div_(255)
    labels = torch.tensor(labels)
    development = split["train"] + split["validation"]
    train = pictures[development]
    labels_dev = labels[development]
    folds = fold_assignments(labels_dev, len(ids))
    model = backbone(args.weights).to(memory_format=torch.channels_last)
    train_features = extract(model, torch.cat([train] + [augment_screenshot(train) for _ in range(AUGMENTATIONS)]))
    rows, best = {}, None
    for name, layers in FEATURES.items():
        for mode in ("closed", "open", "gated"):
            thresholds, result = cross_validate(joined(train_features, layers), labels_dev, folds, unlisted, mode)
            variant = name + "-" + mode
            rows[variant] = {**result, "thresholds": thresholds}
            print(variant, rows[variant], flush=True)
            score = (result["rejected"] >= .80 * result["unfamiliar"],
                     utility(result), result["confirmed"], result["top1"])
            if best is None or score > best[0]:
                best = (score, variant, layers, mode, thresholds)
    _, variant, layers, mode, thresholds = best
    train_labels = labels_dev.repeat(1 + AUGMENTATIONS)
    head, gate = fit_heads(joined(train_features, layers), train_labels, unlisted, mode)
    test_indices = split["test"]
    truth = labels[test_indices]
    test = predictions(head, joined(extract(model, pictures[test_indices]), layers), gate)
    legacy = torch.tensor([original in legacy_tests for _, original, _ in held_out])
    result = measure(test, truth, unlisted, thresholds)
    result["legacy"] = measure(tuple(value[legacy] for value in test), truth[legacy], unlisted, thresholds)
    result["perRole"] = {
        role: {
            "total": int((truth == index).sum()),
            "correct": int(((truth == index) & (test[0] == index)).sum()),
        }
        for index, role in enumerate(ids[:-1])
    }
    report = {"selected": variant, "folds": FOLDS, "validation": rows, "test": result}
    args.output.mkdir(parents=True, exist_ok=True)
    write_atomic(args.output / "comparison.json", json.dumps(report, indent=2).encode("utf-8"))
    classes = ids[:head.out_features] if gate is None else ids
    torch.save({"layers": layers, "classes": classes, "head": head.state_dict(), "thresholds": thresholds,
                "gate": gate.state_dict() if gate is not None else None}, args.output / "head.pth")
    final_split = {"train": development, "test": test_indices}
    known_counts = {name: int((labels[indices] != unlisted).sum()) for name, indices in final_split.items()}
    manifest = {
        "size": SIZE,
        "architecture": "mobilenet-v3",
        "classes": [
            {field: role.get(field, "") for field in ("id", "name", "title", "work", "person")}
            for role in roles if role["id"] != UNLISTED
        ],
        "counts": known_counts,
        "testCorrect": result["top1"],
        "thresholds": thresholds,
        "evaluation": result,
        "runs": len(rows),
        "folds": FOLDS,
    }
    if UNLISTED in classes:
        manifest["rejectId"] = UNLISTED
        manifest["unfamiliarCounts"] = {name: len(indices) - known_counts[name] for name, indices in final_split.items()}
    demo = [sample for sample in held_out if sample[0] != UNLISTED]
    write_web_model(args.output, browser_pack(model, head, layers, gate), manifest, demo)
    print(variant, result, flush=True)


if __name__ == "__main__":
    main()
