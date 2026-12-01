"""Optional local CCIP inference over the current public character atlas."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import math
from pathlib import Path
import subprocess
import sys
from threading import Lock, Timer

from backend.paths import ROOT

MODEL_DIR = ROOT / ".work" / "character-similarity"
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
_lock = Lock()
_io = ThreadPoolExecutor(max_workers=1, thread_name_prefix="character-model-io")
_session = None
_idle = None


class Busy(Exception):
    pass


def available():
    return (ATLAS.is_file() and INDEX.is_file() and
            all((MODEL_DIR / file).is_file() for file in WEIGHTS) and bool(interpreter()))


def interpreter():
    try:
        executable = Path((MODEL_DIR / "python-path.txt").read_text(encoding="utf-8").strip())
        return str(executable) if executable.is_absolute() and executable.is_file() else ""
    except (OSError, ValueError):
        return ""


def verified(path):
    size, checksum = WEIGHTS[path.name]
    if not path.is_file() or path.stat().st_size != size:
        return False
    digest = sha256()
    with path.open("rb") as file:
        for block in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest() == checksum


def read_atlas():
    with ATLAS.open(encoding="utf-8") as file:
        atlas = json.load(file)
    ids = [role["id"] for role in atlas["roles"]]
    if not (0 < len(ids) <= 2000) or len(set(ids)) != len(ids):
        raise ValueError("Invalid atlas identifiers")
    return atlas, ids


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

    def distances(self, frame, vectors):
        image = self.Image.frombytes("RGBA", (FRAME_SIZE, FRAME_SIZE), frame)
        query = self.vector(image)[None]
        for start in range(0, len(vectors), SCORE_BATCH):
            batch = self.np.concatenate((query, vectors[start:start + SCORE_BATCH]))
            yield from self.metrics.run(["output"], {"input": batch})[0][0][1:]


def _load():
    atlas, ids = read_atlas()
    model = ImageModel()
    with model.np.load(INDEX, allow_pickle=False) as index:
        vectors = index["vectors"]
        if (index["sprite"].item() != atlas["portraits"]["file"] or index["ids"].tolist() != ids or
                vectors.shape != (len(ids), 768) or
                vectors.dtype != model.np.float32 or not model.np.isfinite(vectors).all()):
            raise ValueError("Character model index does not match the atlas")
    return model, ids, vectors


class _ModelSession:
    def __init__(self, executable, revision):
        self.revision = revision
        # The ONNX runtime stays in its configured Python environment.
        self.process = subprocess.Popen(
            [executable, "-B", "-m", "backend.character_similarity", "--serve"],
            cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )

    def request(self, frame):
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


def compare(frame):
    global _session, _idle
    if len(frame) != PIXEL_BYTES:
        raise ValueError("Invalid character crop")
    if not _lock.acquire(blocking=False):
        raise Busy()
    try:
        _clear_idle_timer()
        executable = interpreter()
        if not executable:
            raise OSError("Missing character model Python runtime")
        sources = (ATLAS, INDEX, *(MODEL_DIR / name for name in WEIGHTS))
        revision = (executable, *(entry.stat().st_mtime_ns for entry in sources))
        if _session is None or _session.revision != revision or _session.process.poll() is not None:
            _stop_session()
            _session = _ModelSession(executable, revision)
        result = _io.submit(_session.request, frame).result(timeout=7)
        timer = Timer(IDLE_SECONDS, lambda: _release_idle(timer))
        timer.daemon = True
        _idle = timer
        timer.start()
        return result
    except Exception:
        _stop_session()
        raise
    finally:
        _lock.release()


def _distances(pixels, model, identifiers, reference_vectors):
    values = list(model.distances(pixels, reference_vectors))
    if len(values) != len(identifiers) or not all(math.isfinite(value) and 0 <= value <= 1 for value in values):
        raise ValueError("Invalid character distances")
    return [[key, round(float(value), 4)] for key, value in zip(identifiers, values)]


def main():
    persistent = sys.argv[1:] == ["--serve"]
    source = sys.stdin.buffer
    pixels = source.read(PIXEL_BYTES if persistent else PIXEL_BYTES + 1)
    if not pixels and persistent:
        return
    if len(pixels) != PIXEL_BYTES:
        raise SystemExit(2)
    state = _load()
    while len(pixels) == PIXEL_BYTES:
        print(json.dumps(_distances(pixels, *state), separators=(",", ":")), flush=True)
        if not persistent:
            return
        pixels = source.read(PIXEL_BYTES)
        if not pixels:
            return
    raise SystemExit(2)


if __name__ == "__main__":
    main()
