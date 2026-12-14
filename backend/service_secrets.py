"""Read deployment-only secrets from the process or a platform-managed mount."""
import os
from pathlib import Path


def service_secret(name):
    location = os.environ.get(name + "_FILE", "").strip()
    if not location:
        return os.environ.get(name, "").strip()
    # An explicit mount supersedes any older environment value, even on failure.
    try:
        path = Path(location)
        if not path.is_absolute() or not path.is_file():
            return ""
        with path.open("rb") as stream:
            raw = stream.read(4097)
        if len(raw) > 4096:
            return ""
        value = raw.decode("ascii").strip()
    except (ValueError, OSError):
        return ""
    return value if value.isprintable() and not any(c.isspace() for c in value) else ""
