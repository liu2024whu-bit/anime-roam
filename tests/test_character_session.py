from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch

from backend import character_similarity as model


class CharacterSessionTests(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.addCleanup(model.close)
        atlas = Path(folder.name) / "portraits.json"
        index = Path(folder.name) / "vectors.npz"
        atlas.touch()
        index.touch()
        stack.enter_context(patch.object(model, "ATLAS", atlas))
        stack.enter_context(patch.object(model, "INDEX", index))
        stack.enter_context(patch.object(model, "WEIGHTS", {}))
        stack.enter_context(patch.object(model, "interpreter", return_value="python"))
        stack.enter_context(patch.object(model, "Timer", side_effect=lambda *_: Mock()))
        self.sessions = []
        stack.enter_context(patch.object(model, "_ModelSession", side_effect=self.make_session))
        self.pixels = bytes(model.PIXEL_BYTES)

    def make_session(self, executable, revision):
        session = Mock(revision=revision)
        session.process.poll.return_value = None
        session.request.return_value = [[1, .14], [2, .30]]
        self.sessions.append(session)
        return session

    def test_reuses_process_and_an_old_idle_timer_cannot_close_it(self):
        first = model.compare(self.pixels)
        before = model._idle
        second = model.compare(self.pixels)
        self.assertEqual(first, second)
        self.assertEqual(len(self.sessions), 1)
        self.assertEqual(self.sessions[0].request.call_count, 2)
        before.cancel.assert_called_once()
        model._release_idle(before)
        self.sessions[0].stop.assert_not_called()
        model._release_idle(model._idle)
        self.sessions[0].stop.assert_called_once()
        self.assertIsNone(model._session)

    def test_failed_process_is_discarded_before_the_next_request(self):
        model.compare(self.pixels)
        self.sessions[0].request.side_effect = OSError("test disconnect")
        with self.assertRaises(OSError):
            model.compare(self.pixels)
        self.sessions[0].stop.assert_called_once()
        self.assertEqual(model.compare(self.pixels), [[1, .14], [2, .30]])
        self.assertEqual(len(self.sessions), 2)

    def test_busy_error_does_not_start_another_model(self):
        with model._lock:
            with self.assertRaises(model.Busy):
                model.compare(self.pixels)
        self.assertEqual(self.sessions, [])
