import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from backend import whu_maas


class WhuFallbackTests(unittest.TestCase):
    def test_service_failure_retries_same_public_message_on_configured_backup(self):
        error = HTTPError(whu_maas.ENDPOINT, 500, "unavailable", {}, None)
        backup = {"model": whu_maas.FALLBACK_MODEL}
        with (
            patch.object(whu_maas, "api_key", return_value="fixture"),
            patch.object(whu_maas, "_complete", side_effect=[error, backup]) as send,
        ):
            self.assertEqual(whu_maas.complete("instructions", "public record"), backup)
        primary, secondary = [call.args for call in send.call_args_list]
        self.assertEqual(primary[:4], (whu_maas.MODEL, "fixture", "instructions", "public record"))
        self.assertEqual(secondary[:4], (whu_maas.FALLBACK_MODEL, "fixture", "instructions", "public record"))
        self.assertLessEqual(secondary[4], 12)

    def test_non_service_errors_do_not_retry(self):
        for status in (400, 401, 429):
            with (
                self.subTest(status=status),
                patch.object(whu_maas, "api_key", return_value="fixture"),
                patch.object(whu_maas, "_complete", side_effect=HTTPError(
                    whu_maas.ENDPOINT, status, "refused", {}, None
                )) as send,
            ):
                with self.assertRaises(HTTPError):
                    whu_maas.complete("instructions", "public record")
                send.assert_called_once()
