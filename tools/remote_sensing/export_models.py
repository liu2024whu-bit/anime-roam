"""Fold convolution/batch normalization and export INT8 weights for the browser."""

import argparse
import base64
import io
import json
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import torch
from PIL import Image
from torch import nn

from models import (
    ATTENTION_HEADS, CNN_CHANNELS, ENCODER_LAYERS, MODELS, PATCH_SIZE,
    RESNET_STRIDES, SIZE,
)
from train import PROJECT, RESULTS

PUBLIC = PROJECT / "insights" / "remote-sensing" / "data"
STRUCTURE = {
    "cnn": {"stages": len(CNN_CHANNELS)},
    "resnet": {"strides": RESNET_STRIDES},
    "transformer": {"patch": PATCH_SIZE, "heads": ATTENTION_HEADS, "layers": ENCODER_LAYERS},
}


def tensors(model):
    for name, module in model.named_modules():
        if isinstance(module, nn.Sequential) and len(module) == 2:
            conv, norm = module
            if isinstance(conv, nn.Conv2d) and isinstance(norm, nn.BatchNorm2d):
                fused = torch.nn.utils.fuse_conv_bn_eval(conv, norm)
                yield f"{name}.weight", fused.weight
                yield f"{name}.bias", fused.bias
        if isinstance(module, (nn.Linear, nn.LayerNorm)) or name == "patch":
            yield f"{name}.weight", module.weight
            yield f"{name}.bias", module.bias
        if isinstance(module, nn.MultiheadAttention):
            yield f"{name}.in_proj.weight", module.in_proj_weight
            yield f"{name}.in_proj.bias", module.in_proj_bias
    for name, param in model.named_parameters(recurse=False):
        yield name, param


def encode_model(name, saved, size=SIZE):
    model = MODELS[name](len(saved["classes"]))
    model.load_state_dict(saved["state"])
    model.eval()
    return encode_weights(name, size, saved["mean"], saved["std"], STRUCTURE[name], tensors(model))


def encode_weights(architecture, size, mean, std, structure, weights, *, channelwise=False):
    indices, values = {}, bytearray()
    for key, tensor in weights:
        array = tensor.detach().numpy()
        shape = list(array.shape)
        if channelwise and key.endswith(".bias"):
            indices[key] = {"shape": shape, "floats": array.tolist()}
            continue
        if channelwise:
            # Folded depthwise filters can differ by orders of magnitude across channels.
            array = array.reshape(shape[0], -1)
            scales = np.abs(array).max(axis=1, keepdims=True) / 127
            scales[scales == 0] = 1.0
            metadata, divisor = scales.flatten().tolist(), scales
        else:
            metadata = divisor = float(np.abs(array).max()) / 127 or 1.0
        indices[key] = {"shape": shape, "offset": len(values), "scale": metadata}
        values.extend(np.clip(np.rint(array / divisor), -127, 127).astype(np.int8).tobytes())
    return {
        "version": 1,
        "architecture": architecture,
        "size": size,
        "mean": mean,
        "std": std,
        "structure": structure,
        "tensors": indices,
        "values": base64.b64encode(values).decode("ascii"),
    }


def write_atomic(path, data):
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_bytes(data)
    temporary.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=RESULTS)
    parser.add_argument("--output", type=Path, default=PUBLIC)
    opt = parser.parse_args()
    opt.output.mkdir(parents=True, exist_ok=True)
    dataset = json.loads((opt.input / "dataset.json").read_text(encoding="utf-8"))
    manifest = {
        "size": SIZE,
        "counts": dataset["counts"],
        "duplicatesRemoved": dataset["duplicatesRemoved"],
        "seed": dataset["seed"],
        "models": {},
        "samples": [],
    }
    with ZipFile(dataset["archive"]) as source:
        for sample in dataset["samples"]:
            filename = f"{sample['class']}.jpg"
            raw = io.BytesIO(source.read(sample["member"]))
            data = io.BytesIO()
            with Image.open(raw) as image:
                image.convert("RGB").save(data, format="JPEG", quality=93)
            write_atomic(opt.output / filename, data.getvalue())
            manifest["samples"].append({"class": sample["class"], "file": filename})
    for name in MODELS:
        saved = torch.load(opt.input / f"{name}.pth", map_location="cpu", weights_only=True)
        if "classes" in manifest and manifest["classes"] != saved["classes"]:
            raise ValueError(f"Class labels differ in the {name} checkpoint")
        manifest["classes"] = saved["classes"]
        pack = encode_model(name, saved)
        script = "/* Generated UC Merced model weights. */\nself.landCoverPack = "
        script += json.dumps(pack, separators=(",", ":")) + ";\n"
        write_atomic(opt.output / f"web_{name}.js", script.encode("utf-8"))
        manifest["models"][name] = saved["metrics"]
        print(f"{name}: {saved['metrics']['testCorrect']}/{dataset['counts']['test']} on the test split")
    write_atomic(opt.output / "manifest.json", json.dumps(manifest, separators=(",", ":")).encode("utf-8"))


if __name__ == "__main__":
    main()
