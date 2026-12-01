"""Cache-aware, interruptible scheduling for the two public feed workers."""
from datetime import datetime, timezone


def refresh_delay(snapshot, interval, *, now=None):
    """Seconds until due; missing, damaged or future cache times are due now.

    A recent failed attempt also owns its normal refresh interval. Older
    snapshots without attempt metadata fall back to their cache timestamp.
    """
    now = now or datetime.now(timezone.utc)
    for key in ("lastAttemptAt", "updatedAt", "lastSuccessAt"):
        value = snapshot.get(key)
        if value is None:
            continue
        try:
            stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
            if stamp.tzinfo is None:
                return 0
            age = (now - stamp).total_seconds()
            return max(0, interval - age) if age >= 0 else 0
        except (AttributeError, TypeError, ValueError, OverflowError):
            return 0
    return 0


def run_refresh_loop(stop, lock, state, interval, refresh, *, now=None, delay_for=refresh_delay):
    """Recheck after cache waits so a manual refresh can move the due time."""
    while not stop.is_set():
        with lock:
            delay = delay_for(state, interval, now=now() if now else None)
        if delay > 0:
            if stop.wait(delay):
                return
            continue
        if stop.is_set():
            return
        try:
            refresh()
        except Exception:
            # A failed transport must not kill the worker or trigger a busy loop.
            pass
        if stop.wait(interval):
            return
