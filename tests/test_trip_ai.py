import json
import unittest
from unittest.mock import patch

from backend import trip_ai


class TripAITests(unittest.TestCase):
    def setUp(self):
        self.graph = {"mode": "walk", "stops": [["fair", True], ["books", False]], "legs": [[0, 2], [2, 0]]}

    @patch("backend.beijing_ai.complete")
    def test_arrangement_uses_only_coarse_graph(self, complete):
        visits = [{"index": 1, "minutes": 30}, {"index": 0, "minutes": 90}]
        complete.return_value = {"choices": [{"message": {"content": json.dumps({"visits": visits})}}]}
        self.assertEqual(trip_ai.arrange(self.graph)["visits"], visits)
        self.assertEqual(json.loads(complete.call_args.args[1]), self.graph)
        with self.assertRaises(ValueError):
            trip_ai.arrange({**self.graph, "address": "example"})
        self.assertEqual(complete.call_count, 1)

    def test_rejects_asymmetric_graph_and_repeated_stops(self):
        with self.assertRaises(ValueError):
            trip_ai.validate({**self.graph, "legs": [[0, 2], [3, 0]]})
        repeated = [{"index": 0, "minutes": 45}] * 2
        with self.assertRaises(ValueError):
            trip_ai.visits_from_response({"choices": [{"message": {"content": json.dumps({"visits": repeated})}}]}, 2)
