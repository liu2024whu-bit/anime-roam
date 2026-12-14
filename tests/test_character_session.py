from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import os
from pathlib import Path
from subprocess import TimeoutExpired
from tempfile import TemporaryDirectory
from threading import BoundedSemaphore, Event
from unittest import TestCase
from unittest.mock import Mock, patch

from backend import character_similarity as model


class CharacterAvailabilityTests(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        self.executable = root / "python.exe"
        atlas = root / "portraits.json"
        index = root / "vectors.npz"
        weights = [root / file for file in model.WEIGHTS]
        for file in (self.executable, atlas, index, *weights):
            file.touch()
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(patch.object(model, "MODEL_DIR", root))
        stack.enter_context(patch.object(model, "ATLAS", atlas))
        stack.enter_context(patch.object(model, "INDEX", index))
        stack.enter_context(patch.object(model, "interpreter", return_value=str(self.executable)))
        stack.enter_context(patch.object(model, "_probe_result", None))
        self.clock = stack.enter_context(patch.object(model, "monotonic", return_value=100.0))
        self.probe_process = stack.enter_context(patch.object(model.subprocess, "run", return_value=Mock(returncode=0)))
        self.weight = weights[0]

    def test_missing_weights_skip_runtime_startup(self):
        self.weight.unlink()
        self.assertFalse(model.available())
        self.probe_process.assert_not_called()

    def test_success_is_reused_for_the_same_executable(self):
        keys = ("BAIDU_MAP_JS_AK", "ROAM_BAIDU_PROXY_AK", "ROAM_WHU_API_KEY", "ROAM_WHU_DEMO_KEY")
        with patch.dict(os.environ, dict.fromkeys(keys, "fixture")):
            self.assertTrue(model.available())
        self.clock.return_value += 30
        self.assertTrue(model.available())
        self.probe_process.assert_called_once()
        args, options = self.probe_process.call_args
        self.assertEqual(args[0][:3], [str(self.executable), "-B", "-c"])
        self.assertIn("get_available_providers", args[0][3])
        for name in keys:
            self.assertNotIn(name, options["env"])
        self.executable.write_bytes(b"replacement")
        self.assertTrue(model.available())
        self.assertEqual(self.probe_process.call_count, 2)

    def test_failed_import_can_recover_after_the_retry_window(self):
        self.probe_process.side_effect = [Mock(returncode=1), Mock(returncode=0)]
        self.assertFalse(model.available())
        self.assertFalse(model.available())
        self.probe_process.assert_called_once()
        self.clock.return_value += model.RUNTIME_PROBE_RETRY_SECONDS + .1
        self.assertTrue(model.available())
        self.assertEqual(self.probe_process.call_count, 2)

    def test_probe_timeout_is_unavailable(self):
        self.probe_process.side_effect = TimeoutExpired("python", model.RUNTIME_PROBE_TIMEOUT)
        self.assertFalse(model.available())

    def test_portable_runtime_has_time_to_import_from_removable_storage(self):
        with patch.object(model, "PORTABLE_PYTHON", self.executable):
            self.assertTrue(model.available())
        self.assertEqual(self.probe_process.call_args.kwargs["timeout"], model.PORTABLE_PROBE_TIMEOUT)
        self.assertGreater(model.PORTABLE_PROBE_TIMEOUT, model.RUNTIME_PROBE_TIMEOUT)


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
        self.trained = Path(folder.name) / "trained.npz"
        stack.enter_context(patch.object(model, "TRAINED", self.trained))
        self.selected = Path(folder.name) / "selected-crop-candidate.npz"
        stack.enter_context(patch.object(model, "SELECTED_CANDIDATE", self.selected))
        stack.enter_context(patch.object(model, "WEIGHTS", {}))
        stack.enter_context(patch.object(model, "interpreter", return_value="python"))
        stack.enter_context(patch.object(model, "Timer", side_effect=lambda *_: Mock()))
        self.sessions = []
        stack.enter_context(patch.object(model, "_ModelSession", side_effect=self.make_session))
        self.pixels = bytes(model.PIXEL_BYTES)

    def make_session(self, executable, revision):
        session = Mock(revision=revision)
        session.process.poll.return_value = None
        session.request.return_value = {"distances": [[1, .14], [2, .30]]}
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

    def test_only_a_new_portable_model_uses_the_longer_response_timeout(self):
        with patch.object(model, "PORTABLE_PYTHON", Path("python")), patch.object(model, "_io") as jobs:
            model.compare(self.pixels)
            model.compare(self.pixels)
        self.assertEqual([call.kwargs["timeout"] for call in jobs.submit.return_value.result.call_args_list],
                         [model.PORTABLE_MODEL_START_TIMEOUT, model.MODEL_RESPONSE_TIMEOUT])

    def test_one_waiting_crop_shares_the_worker_and_the_queue_stays_bounded(self):
        working, queued, release = Event(), Event(), Event()
        queue = BoundedSemaphore(2)

        def admit(*, blocking):
            accepted = queue.acquire(blocking=blocking)
            if accepted and working.is_set():
                queued.set()
            return accepted

        def make_session(executable, revision):
            session = self.make_session(executable, revision)

            def request(_frame, submitted):
                if not submitted:
                    working.set()
                    self.assertTrue(release.wait(3))
                return {"submitted": submitted}

            session.request.side_effect = request
            return session

        with patch.object(model, "_jobs", Mock(acquire=admit, release=queue.release)), patch.object(
                model, "_ModelSession", side_effect=make_session), ThreadPoolExecutor(max_workers=2) as requests:
            first = requests.submit(model.compare, self.pixels)
            try:
                self.assertTrue(working.wait(3))
                second = requests.submit(model.compare, self.pixels, submitted=True)
                self.assertTrue(queued.wait(3))
                with self.assertRaises(model.Busy):
                    model.compare(self.pixels)
            finally:
                release.set()
            self.assertEqual(first.result(timeout=3), {"submitted": False})
            self.assertEqual(second.result(timeout=3), {"submitted": True})
            self.assertEqual(len(self.sessions), 1)

    def test_failed_process_is_discarded_before_the_next_request(self):
        model.compare(self.pixels)
        self.sessions[0].request.side_effect = OSError("test disconnect")
        with self.assertRaises(OSError):
            model.compare(self.pixels)
        self.sessions[0].stop.assert_called_once()
        self.assertEqual(model.compare(self.pixels), {"distances": [[1, .14], [2, .30]]})
        self.assertEqual(len(self.sessions), 2)

    def test_restarts_after_trained_weights_are_added_or_removed(self):
        model.compare(self.pixels)
        self.trained.touch()
        model.compare(self.pixels)
        self.trained.unlink()
        model.compare(self.pixels)
        self.assertEqual(len(self.sessions), 3)
        for session in self.sessions[:2]:
            session.stop.assert_called_once()

    def test_regular_and_submitted_crops_use_the_same_worker(self):
        model.compare(self.pixels)
        self.sessions[0].request.assert_called_once_with(self.pixels, False)
        model.compare(self.pixels, submitted=True)
        self.sessions[0].request.assert_called_with(self.pixels, True)
        self.assertEqual(len(self.sessions), 1)

    def test_restarts_after_selected_crop_bundle_changes(self):
        model.compare(self.pixels, submitted=True)
        self.selected.write_bytes(b"first")
        model.compare(self.pixels, submitted=True)
        self.selected.write_bytes(b"replacement")
        model.compare(self.pixels, submitted=True)
        self.selected.unlink()
        model.compare(self.pixels, submitted=True)
        self.assertEqual(len(self.sessions), 4)
        for session in self.sessions[:3]:
            session.stop.assert_called_once()

    def test_selected_candidate_only_checks_abstentions_on_the_same_vector(self):
        engine = Mock()
        engine.distances.return_value = [.15]
        trained = Mock()
        trained.classify.return_value = "giyu"
        candidate = Mock()
        candidate.confirm.return_value = "bgm-99637"
        first = model._result(self.pixels, engine, [1], Mock(), trained, selected_crop=candidate)
        self.assertEqual(first["trainedRole"], "giyu")
        self.assertNotIn("cropCandidate", first)
        candidate.confirm.assert_not_called()
        engine.vector.reset_mock()
        trained.classify.return_value = None
        next_result = model._result(self.pixels, engine, [1], Mock(), trained, selected_crop=candidate)
        self.assertIsNone(next_result["trainedRole"])
        self.assertEqual(next_result["cropCandidate"], "bgm-99637")
        engine.vector.assert_called_once()
        candidate.confirm.assert_called_once_with(engine.vector.return_value)
