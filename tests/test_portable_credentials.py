from contextlib import redirect_stdout
from io import StringIO
import os
import unittest
from unittest.mock import call, patch

from backend import whu_maas, windows_credentials
import server


class PortableCredentialsTests(unittest.TestCase):
    def test_portable_runtime_reuses_the_windows_account_credentials(self):
        with patch.dict(os.environ, {"BAIDU_MAP_JS_AK": "", "ROAM_WHU_API_KEY": ""}), \
                patch.object(windows_credentials, "read", side_effect=["local-map-fixture", "local-ai-fixture"]) as read:
            self.assertEqual(server.map_config()["ak"], "local-map-fixture")
            self.assertEqual(whu_maas.api_key(), "local-ai-fixture")
        self.assertEqual(read.call_args_list, [call(server.BAIDU_CREDENTIAL), call(whu_maas.CREDENTIAL_TARGET)])

    def test_each_process_override_takes_precedence_and_guests_get_no_local_credentials(self):
        with patch.dict(os.environ, {"BAIDU_MAP_JS_AK": "session-map-fixture", "ROAM_WHU_API_KEY": "session-ai-fixture"}), \
                patch.object(windows_credentials, "read") as read:
            self.assertEqual(server.map_config()["ak"], "session-map-fixture")
            self.assertEqual(whu_maas.api_key(), "session-ai-fixture")
            with whu_maas.visitor_credentials(""):
                self.assertFalse(whu_maas.available())
        read.assert_not_called()

    def test_configure_can_reuse_an_existing_service_and_only_remember_new_input(self):
        for decision in ("", "Y"):
            with self.subTest(decision=decision), \
                    patch.dict(os.environ, {"BAIDU_MAP_JS_AK": "old-map-fixture", "ROAM_WHU_API_KEY": "old-ai-fixture"}), \
                    patch.object(server.sys.stdin, "isatty", return_value=True), \
                    patch.object(server.sys.stderr, "isatty", return_value=True), \
                    patch.object(server, "getpass", side_effect=["", "new-ai-fixture"]), \
                    patch("builtins.input", return_value=decision), \
                    patch.object(windows_credentials, "available", return_value=True), \
                    patch.object(windows_credentials, "save", return_value=True) as save, \
                    redirect_stdout(StringIO()) as output:
                self.assertTrue(server.configure_portable_services())
                self.assertEqual(os.environ["BAIDU_MAP_JS_AK"], "old-map-fixture")
                self.assertEqual(os.environ["ROAM_WHU_API_KEY"], "new-ai-fixture")
                self.assertNotIn("new-ai-fixture", output.getvalue())
                if decision:
                    save.assert_called_once_with(whu_maas.CREDENTIAL_TARGET, "new-ai-fixture", account="MaaS")
                else:
                    save.assert_not_called()
