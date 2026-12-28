import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import HTTPServer
from server import make_handler, validate_request


class FakeGenerator:
    def health(self):
        return {"model": "test-local", "localOnly": True, "device": "Mock CUDA GPU", "steps": 50}

    def generate(self, data):
        return {
            "model": "test-local",
            "duration": data.get("duration", 3.0),
            "steps": data.get("steps", 50),
            "candidates": [{"seed": seed, "pcm": [0.1] * 1600, "sampleRate": 16000} for seed in data["seeds"]],
        }


class CompanionTests(unittest.TestCase):
    def test_validation(self):
        self.assertEqual(validate_request({"prompt": "bark", "seeds": [1, 2]}), ("bark", [1, 2]))
        self.assertEqual(
            validate_request({"prompt": "cello", "seeds": [42], "duration": 5.0, "steps": 40, "guidanceScale": 4.0, "negativePrompt": "noise"}),
            ("cello", [42]),
        )
        for seeds in [[], [True], [-1], [2**32], [1] * 5]:
            with self.assertRaises(ValueError):
                validate_request({"prompt": "bark", "seeds": seeds})
        for bad in [
            {"prompt": "bark", "seeds": [1], "duration": 0.2},
            {"prompt": "bark", "seeds": [1], "duration": 99},
            {"prompt": "bark", "seeds": [1], "steps": 5},
            {"prompt": "bark", "seeds": [1], "steps": 500},
            {"prompt": "bark", "seeds": [1], "guidanceScale": 0.5},
        ]:
            with self.assertRaises(ValueError):
                validate_request(bad)

    def test_http_origin_health_and_generation_contract(self):
        server = HTTPServer(("127.0.0.1", 0), make_handler(FakeGenerator(), "http://127.0.0.1:5173"))
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            health_url = f"http://127.0.0.1:{server.server_port}/health"
            with urllib.request.urlopen(health_url) as response:
                health = json.load(response)
                self.assertEqual(health["device"], "Mock CUDA GPU")
                self.assertTrue(health["localOnly"])
            url = f"http://127.0.0.1:{server.server_port}/generate"
            body = json.dumps({"prompt": "bark", "seeds": [12, 13], "duration": 4.5, "steps": 30}).encode()
            good = urllib.request.Request(url, body, {"Content-Type": "application/json", "Origin": "http://127.0.0.1:5173"})
            with urllib.request.urlopen(good) as response:
                self.assertEqual(response.headers["Access-Control-Allow-Origin"], "http://127.0.0.1:5173")
                payload = json.load(response)
                self.assertEqual(len(payload["candidates"]), 2)
                self.assertEqual(payload["duration"], 4.5)
                self.assertEqual(payload["steps"], 30)
            bad = urllib.request.Request(url, body, {"Content-Type": "application/json", "Origin": "https://unrelated.test"})
            with self.assertRaises(urllib.error.HTTPError) as caught:
                urllib.request.urlopen(bad)
            with caught.exception as response:
                self.assertEqual(response.code, 403)
        finally:
            server.shutdown()
            worker.join()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
