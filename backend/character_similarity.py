"""Optional local or explicitly hosted character comparison in a CPU worker."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from io import BytesIO
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
from threading import BoundedSemaphore, Lock, Timer
from time import monotonic
from zipfile import BadZipFile

from backend import character_selected_crop
from backend.paths import ROOT

PORTABLE_PYTHON = ROOT / "runtime" / "python.exe"
CLOUD_RECOGNITION = os.environ.get("ROAM_CLOUD_RECOGNITION") == "1"
API_PATH = "/api/character-similarity"
MODEL_DIR = (
    ROOT / "models" if CLOUD_RECOGNITION or PORTABLE_PYTHON.is_file() else ROOT / ".work"
) / "character-similarity"
TRAINED = MODEL_DIR / "trained-characters.npz"
SELECTED_CANDIDATE = MODEL_DIR / character_selected_crop.ASSET_NAME
ATLAS = ROOT / "insights" / "character-recognition" / "data" / "references.json"
INDEX = ATLAS.with_name("ccip-references.npz")
WEIGHTS = {
    "model_feat.onnx": (150248245, "4ea118d16496274f4f6e08d3afc768cc592389e8f7f32f8732ce2215c228ac5f"),
    "model_metrics.onnx": (1649, "7e4646fdfbe369ad485b227ec47ac4092c98b8deef3af44e19fdbd8ba7bc25c1"),
}
MODEL_URL = ("https://huggingface.co/deepghs/ccip_onnx/resolve/"
             "eb2acdd29af1703388d3d0c04221add322bc9110/ccip-caformer-24-randaug-pruned/")
FRAME_SIZE = 320
PIXEL_BYTES = FRAME_SIZE ** 2 * 4
SCORE_BATCH = 48
IDLE_SECONDS = 45
RESPONSE_LIMIT = 96 * 1024
RUNTIME_PROBE_TIMEOUT = 3
PORTABLE_PROBE_TIMEOUT = 8
MODEL_RESPONSE_TIMEOUT = 7
PORTABLE_MODEL_START_TIMEOUT = 18
RUNTIME_PROBE_RETRY_SECONDS = 2
_lock = Lock()
# One active crop and one waiting crop share the local worker.
_jobs = BoundedSemaphore(2)
_io = ThreadPoolExecutor(max_workers=1, thread_name_prefix="character-model-io")
_session = None
_idle = None
_probe_lock = Lock()
_probe_result = None


class Busy(Exception):
    pass


def cloud_enabled(access):
    return bool(access and access.demo and CLOUD_RECOGNITION)


def available():
    files = (ATLAS, INDEX, *(MODEL_DIR / file for file in WEIGHTS))
    if CLOUD_RECOGNITION:
        files += (TRAINED, SELECTED_CANDIDATE)
    if not all(file.is_file() for file in files):
        return False
    executable = interpreter()
    return bool(executable) and _runtime_available(executable)


def interpreter():
    if CLOUD_RECOGNITION:
        return sys.executable
    if PORTABLE_PYTHON.is_file():
        return str(PORTABLE_PYTHON)
    try:
        executable = Path((MODEL_DIR / "python-path.txt").read_text(encoding="utf-8").strip())
        return str(executable) if executable.is_absolute() and executable.is_file() else ""
    except (OSError, ValueError):
        return ""


def _runtime_process_options():
    return {
        "cwd": ROOT,
        "env": {name: value for name, value in os.environ.items()
                if name.upper() not in {"BAIDU_MAP_JS_AK", "ROAM_BAIDU_PROXY_AK",
                                        "ROAM_WHU_API_KEY", "ROAM_WHU_DEMO_KEY",
                                        "ROAM_BAIDU_PROXY_AK_FILE", "ROAM_WHU_DEMO_KEY_FILE"}},
        "creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0),
    }


def _probe_runtime(executable):
    check = ("from onnxruntime import get_available_providers\n"
             "from PIL import Image\n"
             "raise SystemExit('CPUExecutionProvider' not in get_available_providers())")
    timeout = PORTABLE_PROBE_TIMEOUT if CLOUD_RECOGNITION or Path(executable) == PORTABLE_PYTHON else RUNTIME_PROBE_TIMEOUT
    try:
        process = subprocess.run(
            [executable, "-B", "-c", check], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL, timeout=timeout, **_runtime_process_options(),
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return process.returncode == 0


def _runtime_available(executable):
    global _probe_result
    with _probe_lock:
        revision = (executable, optional_revision(Path(executable)))
        if _probe_result is not None:
            tested, ready, retry_after = _probe_result
            if tested == revision and (ready or monotonic() < retry_after):
                return ready
        ready = _probe_runtime(executable)
        _probe_result = (revision, ready, monotonic() + RUNTIME_PROBE_RETRY_SECONDS)
        return ready


def verified(path):
    size, checksum = WEIGHTS[path.name]
    if not path.is_file() or path.stat().st_size != size:
        return False
    digest = sha256()
    with path.open("rb") as file:
        for block in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest() == checksum


def read_atlas(path=None):
    with (path or ATLAS).open(encoding="utf-8") as file:
        atlas = json.load(file)
    ids = [role["id"] for role in atlas["roles"]]
    if (not 0 < len(ids) <= 2000 or any(type(key) is not int or not 0 < key < 1_000_000_000 for key in ids) or
            len(set(ids)) != len(ids)):
        raise ValueError("Invalid atlas identifiers")
    return atlas, ids


def portrait_sheets(atlas):
    portraits = atlas["portraits"]
    return portraits if isinstance(portraits, list) else [{**portraits, "count": len(atlas["roles"])}]


def portrait_identity(atlas):
    return "/".join(sheet["file"] for sheet in portrait_sheets(atlas))


class ImageModel:
    def __init__(self):
        import onnxruntime as ort
        import numpy as np
        from PIL import Image

        self.np, self.Image = np, Image
        options = ort.SessionOptions()
        options.intra_op_num_threads = 4
        options.inter_op_num_threads = 1
        options.log_severity_level = 3
        for file in WEIGHTS:
            if not verified(MODEL_DIR / file):
                raise ValueError("Invalid character model weights")
        self.features, self.metrics = [
            ort.InferenceSession(str(MODEL_DIR / file), options, providers=["CPUExecutionProvider"])
            for file in WEIGHTS
        ]
        self.mean = np.array([.48145466, .4578275, .40821073], dtype=np.float32)[:, None, None]
        self.std = np.array([.26862954, .26130258, .27577711], dtype=np.float32)[:, None, None]

    def vector(self, image):
        image = image.convert("RGB").resize((384, 384), self.Image.Resampling.BILINEAR)
        data = self.np.asarray(image, dtype=self.np.float32).transpose(2, 0, 1)
        normalized = (data / 255 - self.mean) / self.std
        return self.features.run(["output"], {"input": normalized[None]})[0][0]

    def distances(self, query, vectors):
        for start in range(0, len(vectors), SCORE_BATCH):
            batch = self.np.concatenate((query[None], vectors[start:start + SCORE_BATCH]))
            yield from self.metrics.run(["output"], {"input": batch})[0][0][1:]


def read_index(path, atlas, ids, np):
    with np.load(path, allow_pickle=False) as index:
        vectors = index["vectors"]
        if (index["sprite"].item() != portrait_identity(atlas) or index["ids"].tolist() != ids or
                vectors.shape != (len(ids), 768) or vectors.dtype != np.float32 or not np.isfinite(vectors).all()):
            raise ValueError("Character model index does not match the atlas")
    return vectors


class TrainedCharacters:
    def __init__(self, data, np, *, weights_sha256=None):
        self.ids = data["ids"].tolist()
        vectors, labels = data["vectors"], data["roles"]
        self.coefficients = data["coefficients"]
        self.gamma, self.maximum, self.margin = (float(data[name].item()) for name in ("gamma", "maximum", "margin"))
        count = len(vectors)
        if (data["backbone"].item() != WEIGHTS["model_feat.onnx"][1] or
                not isinstance(self.ids, list) or not 2 <= len(self.ids) <= 60 or
                not all(isinstance(name, str) and re.fullmatch(r"[a-z0-9-]{1,40}", name) for name in self.ids) or
                len(set(self.ids)) != len(self.ids) or not len(self.ids) <= count <= 2000 or
                vectors.dtype != np.float32 or vectors.shape != (count, 768) or
                not np.isfinite(vectors).all() or labels.shape != (count,) or labels.dtype.kind not in "iu" or
                set(labels.tolist()) != set(range(len(self.ids))) or
                self.coefficients.dtype != np.float32 or self.coefficients.shape != (count, len(self.ids)) or
                not np.isfinite(self.coefficients).all() or
                not (0 < self.gamma <= 30 and 0 < self.maximum < 1 and 0 <= self.margin < 1)):
            raise ValueError("Invalid trained character weights")
        lengths = np.linalg.norm(vectors, axis=1, keepdims=True)
        if not np.isfinite(lengths).all() or (lengths <= 0).any():
            raise ValueError("Invalid trained character vectors")
        self.normalized = vectors / lengths
        self.labels = labels
        self.weights_sha256 = weights_sha256
        self.references = [vectors[labels == key] for key in range(len(self.ids))]
        self.coverage = {"roleCount": len(self.ids), "cropCount": count}

    def classify(self, model, query):
        np = model.np
        length = np.linalg.norm(query)
        if not np.isfinite(length) or length <= 0:
            return None
        cosine = np.clip(self.normalized @ (query / length), -1, 1)
        scores = np.exp(self.gamma * (cosine - 1)) @ self.coefficients
        if not np.isfinite(scores).all():
            return None
        winner, second = np.argsort(-scores, kind="stable")[:2]
        if scores[winner] - scores[second] < self.margin:
            return None
        distance = min(model.distances(query, self.references[winner]))
        return self.ids[winner] if 0 <= distance <= self.maximum else None


def read_trained(np):
    try:
        with TRAINED.open("rb") as stream:
            blob = stream.read(8_000_001)
        if len(blob) > 8_000_000:
            return None
        with np.load(BytesIO(blob), allow_pickle=False) as data:
            return TrainedCharacters(data, np, weights_sha256=sha256(blob).hexdigest())
    except (OSError, ValueError, KeyError, TypeError, EOFError, BadZipFile):
        return None


def optional_revision(path):
    try:
        stamp = path.stat()
        return stamp.st_dev, stamp.st_ino, stamp.st_mtime_ns, stamp.st_size
    except OSError:
        return None


def _load():
    atlas, ids = read_atlas()
    model = ImageModel()
    return model, ids, read_index(INDEX, atlas, ids, model.np), read_trained(model.np)


class _ModelSession:
    def __init__(self, executable, revision):
        self.revision = revision
        # The ONNX runtime stays in its configured Python environment.
        self.process = subprocess.Popen(
            [executable, "-B", "-m", "backend.character_similarity", "--serve-selected"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, **_runtime_process_options(),
        )

    def request(self, frame, submitted):
        self.process.stdin.write(bytes((submitted is True,)))
        self.process.stdin.write(frame)
        self.process.stdin.flush()
        line = self.process.stdout.readline(RESPONSE_LIMIT)
        if not line.endswith(b"\n"):
            raise OSError("Incomplete character model response")
        return json.loads(line)

    def stop(self):
        process = self.process
        if process.poll() is None:
            process.kill()
        process.wait(timeout=2)
        try:
            process.stdin.close()
        except BrokenPipeError:
            pass
        finally:
            process.stdout.close()


def _clear_idle_timer():
    global _idle
    if _idle is not None:
        _idle.cancel()
        _idle = None


def _stop_session():
    global _session
    session, _session = _session, None
    if session is not None:
        session.stop()


def _release_idle(timer):
    with _lock:
        if timer is _idle:
            _clear_idle_timer()
            _stop_session()


def close():
    with _lock:
        _clear_idle_timer()
        _stop_session()


def compare(frame, *, submitted=False):
    if len(frame) != PIXEL_BYTES:
        raise ValueError("Invalid character crop")
    if not _jobs.acquire(blocking=False):
        raise Busy()
    try:
        with _lock:
            return _compare_locked(frame, submitted)
    finally:
        _jobs.release()


def _compare_locked(frame, submitted):
    global _session, _idle
    try:
        _clear_idle_timer()
        executable = interpreter()
        if not executable:
            raise OSError("Missing character model Python runtime")
        sources = (ATLAS, INDEX, *(MODEL_DIR / name for name in WEIGHTS))
        revision = (executable, *(entry.stat().st_mtime_ns for entry in sources),
                    optional_revision(TRAINED), optional_revision(SELECTED_CANDIDATE))
        timeout = MODEL_RESPONSE_TIMEOUT
        if _session is None or _session.revision != revision or _session.process.poll() is not None:
            _stop_session()
            _session = _ModelSession(executable, revision)
            if CLOUD_RECOGNITION or Path(executable) == PORTABLE_PYTHON:
                timeout = PORTABLE_MODEL_START_TIMEOUT
        result = _io.submit(_session.request, frame, submitted).result(timeout=timeout)
        timer = Timer(IDLE_SECONDS, lambda: _release_idle(timer))
        timer.daemon = True
        _idle = timer
        timer.start()
        return result
    except Exception:
        _stop_session()
        raise


def _result(pixels, model, identifiers, reference_vectors, trained, *, selected_crop=None):
    image = model.Image.frombytes("RGBA", (FRAME_SIZE, FRAME_SIZE), pixels)
    query = model.vector(image)
    values = list(model.distances(query, reference_vectors))
    if len(values) != len(identifiers) or not all(math.isfinite(value) and 0 <= value <= 1 for value in values):
        raise ValueError("Invalid character distances")
    result = {"distances": [[key, round(float(value), 4)] for key, value in zip(identifiers, values)]}
    if trained is not None:
        role = trained.classify(model, query)
        if role is None and selected_crop is not None:
            # A crop-only match isn't independent evidence from the main classifier.
            result["cropCandidate"] = selected_crop.confirm(query)
        result["trainedRole"] = role
        result["trainedCoverage"] = trained.coverage
    return result


def main():
    with_selection = sys.argv[1:] == ["--serve-selected"]
    persistent = with_selection or sys.argv[1:] == ["--serve"]
    source = sys.stdin.buffer
    state = selected_crop = None
    while True:
        # Older running previews use --serve and send only RGBA pixels.
        marker = source.read(1) if with_selection else bytes(1)
        if not marker:
            return
        if marker[0] not in (0, 1):
            raise SystemExit(2)
        pixels = source.read(PIXEL_BYTES if persistent else PIXEL_BYTES + 1)
        if not pixels and persistent and not with_selection:
            return
        if len(pixels) != PIXEL_BYTES:
            raise SystemExit(2)
        if state is None:
            state = _load()
            if with_selection:
                model, _, _, trained = state
                hashes = {name: spec[1] for name, spec in WEIGHTS.items()}
                selected_crop = character_selected_crop.load(SELECTED_CANDIDATE, trained, model.np, hashes)
        result = _result(pixels, *state, selected_crop=selected_crop if marker[0] else None)
        del pixels
        print(json.dumps(result, separators=(",", ":")), flush=True)
        if not persistent:
            return


if __name__ == "__main__":
    main()
