import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from backend import baidu_map_proxy, whu_maas
from backend.service_secrets import service_secret


class MountedConfigurationTests(TestCase):
    def test_rotating_mount_does_not_fall_back_to_a_stale_value(self):
        with TemporaryDirectory() as root:
            marker = Path(root).resolve() / "value"
            with patch.dict(os.environ, {"EXAMPLE": "initial", "EXAMPLE_FILE": str(marker)}):
                self.assertEqual(service_secret("EXAMPLE"), "")
                marker.write_bytes(b"sample\n")
                self.assertEqual(service_secret("EXAMPLE"), "sample")
                marker.write_bytes(b"replacement\r\n")
                self.assertEqual(service_secret("EXAMPLE"), "replacement")
                for invalid in (b"a\nb", b"z" * 4097, b"", b"\xff", b"a\0b"):
                    marker.write_bytes(invalid)
                    self.assertEqual(service_secret("EXAMPLE"), "")

    def test_missing_or_relative_mount_is_not_a_credential(self):
        with patch.dict(os.environ, {"ROAM_BAIDU_PROXY_AK_FILE": "invalid",
                                     "ROAM_WHU_DEMO_KEY_FILE": "invalid"}):
            self.assertFalse(baidu_map_proxy.managed_key())
            self.assertFalse(whu_maas.demo_key())
