"""Optional same-character interpolation for an explicitly submitted crop."""

from hashlib import sha256
from io import BytesIO
from itertools import combinations
from zipfile import BadZipFile


TARGET = "bgm-99637"
ASSET_NAME = "selected-crop-candidate.npz"
# The candidate was validated with these exact local weights and both CCIP sessions.
ASSET_SIZE = 244_869
ASSET_SHA256 = "0fc905e01f8f7b11afd57814ddeb8c30d916201bd1b8c6b2c210ce96ea270de5"
TRAINED_SHA256 = "8cf310e00a146c8a5e78c768c8ee86c7daf72a1734bf5bfbfdb5aa324b336dfb"
ONNX_SHA256 = {
    "model_feat.onnx": "4ea118d16496274f4f6e08d3afc768cc592389e8f7f32f8732ce2215c228ac5f",
    "model_metrics.onnx": "7e4646fdfbe369ad485b227ec47ac4092c98b8deef3af44e19fdbd8ba7bc25c1",
}
MINIMUM_FRACTION = .125


class SelectedCrop:
    def __init__(self, head, np, groups, boundary):
        self.head = head
        self.np = np
        self.target = head.ids.index(TARGET)
        self.boundary = boundary
        pairs = [(left, right) for left, right in combinations(range(len(head.labels)), 2)
                 if head.labels[left] == head.labels[right] and groups[left] != groups[right]]
        if not pairs:
            raise ValueError("Selected crop candidate has no cross-scene reference pairs")
        left, right = np.asarray(pairs).T
        self.from_points = head.normalized[left]
        self.directions = head.normalized[right] - self.from_points
        self.lengths = np.einsum("ij,ij->i", self.directions, self.directions)
        self.pair_labels = head.labels[left]
        if np.any(self.lengths < 1e-8) or self.target not in self.pair_labels:
            raise ValueError("Invalid cross-scene reference pairs")
        self.has_pairs = np.isin(np.arange(len(head.ids)), self.pair_labels)

    def confirm(self, vector):
        np, head = self.np, self.head
        length = np.linalg.norm(vector)
        if not np.isfinite(length) or length <= 0:
            return None
        query = vector / length
        similarity = head.normalized @ query
        scores = np.exp(head.gamma * (np.clip(similarity, -1, 1) - 1)) @ head.coefficients
        if not np.isfinite(scores).all() or int(scores.argmax()) != self.target:
            return None

        nearest = np.full(len(head.ids), np.inf)
        np.minimum.at(nearest, head.labels, np.maximum(0, 2 - 2 * similarity))
        delta = query - self.from_points
        dot = np.einsum("ij,ij->i", delta, self.directions)
        fraction = np.clip(dot / self.lengths, MINIMUM_FRACTION, 1 - MINIMUM_FRACTION)
        residual = np.einsum("ij,ij->i", delta, delta) - 2 * fraction * dot + fraction**2 * self.lengths
        distances = np.where(self.has_pairs, np.inf, nearest)
        np.minimum.at(distances, self.pair_labels, np.maximum(0, residual))
        return TARGET if int(distances.argmin()) == self.target and distances[self.target] <= self.boundary else None


def load(path, head, np, model_hashes):
    if head is None or head.weights_sha256 != TRAINED_SHA256 or model_hashes != ONNX_SHA256:
        return None
    try:
        with path.open("rb") as stream:
            blob = stream.read(ASSET_SIZE + 1)
        if len(blob) != ASSET_SIZE or sha256(blob).hexdigest() != ASSET_SHA256:
            return None
        with np.load(BytesIO(blob), allow_pickle=False) as data:
            roles, groups, thresholds = data["roles"], data["groups"], data["thresholds"]
            if (roles.tolist() != head.ids or groups.shape != head.labels.shape or groups.dtype.kind != "U"
                    or np.any(groups == "") or not np.array_equal(data["labels"], head.labels)
                    or not np.array_equal(data["normalized"], head.normalized)
                    or thresholds.shape != (2,) or thresholds.dtype.kind != "f"
                    or not np.isfinite(thresholds).all() or np.any(thresholds <= 0) or np.any(thresholds > 4)):
                return None
            return SelectedCrop(head, np, groups, float(thresholds[1]))
    except (OSError, ValueError, KeyError, TypeError, EOFError, BadZipFile):
        return None
