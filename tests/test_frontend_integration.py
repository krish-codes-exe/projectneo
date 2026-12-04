"""Integration tests verifying the built frontend PWA is served by FastAPI."""

from __future__ import annotations

import shutil
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


class FrontendIntegrationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = Path(tempfile.mkdtemp(prefix="eventshield_fe_test_"))
        self.settings = Settings(
            db_path=self.tmpdir / "test.db",
            upload_dir=self.tmpdir / "uploads",
            secret_key="test-authority-secret",
            enable_background_scheduler=False,
        )
        self.app = create_app(self.settings)
        self.client = TestClient(self.app)

    def tearDown(self) -> None:
        self.client.close()
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def test_frontend_spa_and_api_routes_coexist(self) -> None:
        dist_index = self.settings.frontend_dist_dir / "index.html"
        self.assertTrue(dist_index.is_file(), f"Missing built frontend at {dist_index}")

        # Root and SPA client routes serve index.html
        for route in ["/", "/sos?zone=GATE_1", "/dashboard", "/responder", "/posters", "/track/demo"]:
            res = self.client.get(route)
            self.assertEqual(res.status_code, 200, f"Route {route} failed")
            self.assertIn("text/html", res.headers.get("content-type", ""))
            self.assertIn('<div id="root"></div>', res.text)

        # Static icon in dist root is served directly
        icon_res = self.client.get("/icon.svg")
        self.assertEqual(icon_res.status_code, 200)
        self.assertIn("<svg", icon_res.text)

        # API routes still work and unknown /api/* returns JSON 404 (not SPA HTML)
        zones_res = self.client.get("/api/zones")
        self.assertEqual(zones_res.status_code, 200)
        self.assertTrue(len(zones_res.json()) >= 8)

        missing_api = self.client.get("/api/does-not-exist")
        self.assertEqual(missing_api.status_code, 404)
        self.assertEqual(missing_api.json().get("detail"), "Not Found")


if __name__ == "__main__":
    unittest.main()
