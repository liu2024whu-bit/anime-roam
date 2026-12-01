import json
import unittest
from unittest.mock import patch

from backend import character_ai


class CharacterAITests(unittest.TestCase):
    def setUp(self):
        character_ai.introduce.cache_clear()
        self.addCleanup(character_ai.introduce.cache_clear)

    @patch("backend.character_ai.beijing_ai.complete")
    def test_intro_uses_public_character_fields(self, complete):
        text = "富冈义勇是鬼杀队的水柱，故事开头与炭治郎相遇。"
        complete.return_value = {"choices": [{"message": {"content": json.dumps({"summary": text})}}]}
        self.assertEqual(character_ai.introduce("giyu")["summary"], text)
        payload = json.loads(complete.call_args.args[1])
        self.assertEqual(set(payload), {"name", "work", "context"})
        self.assertEqual(payload["name"], "富冈义勇")
        self.assertEqual(payload["work"], "鬼灭之刃")
        character_ai.introduce("giyu")
        complete.assert_called_once()

    @patch("backend.character_ai.beijing_ai.complete")
    def test_custom_label_does_not_reach_provider(self, complete):
        with self.assertRaises(KeyError):
            character_ai.introduce("custom-character")
        complete.assert_not_called()

    @patch("backend.character_ai.beijing_ai.complete")
    def test_link_in_generated_introduction_is_rejected(self, complete):
        complete.return_value = {
            "choices": [{"message": {"content": '{"summary":"可在 https://example.com 查看角色介绍。"}'}}]
        }
        with self.assertRaises(ValueError):
            character_ai.introduce("kakashi")
