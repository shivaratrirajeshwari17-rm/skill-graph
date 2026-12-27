"""API integration tests for /parse-extract, /analyze, and service-key auth."""

from __future__ import annotations

import io
from pathlib import Path

from fastapi.testclient import TestClient
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

from app.core.config import get_settings
from app.main import create_app


def _sample_pdf() -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=letter)
    c.drawString(60, 740, "Jordan Sample")
    c.drawString(60, 710, "Skills")
    c.drawString(60, 690, "Python, FastAPI, SQL, Docker, Git")
    c.drawString(60, 650, "Experience")
    c.drawString(60, 630, "Built REST APIs using Python and FastAPI with automated testing.")
    c.showPage()
    c.save()
    return buf.getvalue()


def test_internal_service_key_enforced_when_configured(monkeypatch) -> None:
    real_data_dir = Path(__file__).resolve().parents[2] / "data"
    monkeypatch.setenv("DATASET_PATH", str(real_data_dir))
    monkeypatch.setenv("INTERNAL_SERVICE_KEY", "super-secret-internal-key")
    monkeypatch.setenv("AI_ENV", "development")
    get_settings.cache_clear()

    try:
        with TestClient(create_app()) as client:
            # Missing key -> 401
            r_unauth = client.post(
                "/analyze",
                json={"roleId": "backend-engineer", "skills": []},
            )
            assert r_unauth.status_code == 401

            # Wrong key -> 401
            r_wrong = client.post(
                "/analyze",
                headers={"X-Internal-Service-Key": "wrong-key"},
                json={"roleId": "backend-engineer", "skills": []},
            )
            assert r_wrong.status_code == 401

            # Valid key -> 200
            r_ok = client.post(
                "/analyze",
                headers={"X-Internal-Service-Key": "super-secret-internal-key"},
                json={
                    "roleId": "backend-engineer",
                    "skills": [
                        {"skillId": "python", "level": 3, "evidenceFactor": 0.8},
                        {"skillId": "sql", "level": 2, "evidenceFactor": 0.5},
                    ],
                },
            )
            assert r_ok.status_code == 200
            body = r_ok.json()
            assert body["datasetVersion"] == "1.0.0"
            assert body["scores"]["matchScore"] > 0
            assert "not a hiring guarantee" in body["disclaimer"].lower()
    finally:
        get_settings.cache_clear()


def test_analyze_rejects_unknown_role_and_skill(monkeypatch) -> None:
    real_data_dir = Path(__file__).resolve().parents[2] / "data"
    monkeypatch.setenv("DATASET_PATH", str(real_data_dir))
    monkeypatch.setenv("INTERNAL_SERVICE_KEY", "")
    monkeypatch.setenv("AI_ENV", "development")
    get_settings.cache_clear()

    try:
        with TestClient(create_app()) as client:
            r_role = client.post("/analyze", json={"roleId": "nope-role", "skills": []})
            assert r_role.status_code == 404

            r_skill = client.post(
                "/analyze",
                json={
                    "roleId": "backend-engineer",
                    "skills": [{"skillId": "made-up-skill", "level": 2, "evidenceFactor": 0.5}],
                },
            )
            assert r_skill.status_code == 422
    finally:
        get_settings.cache_clear()


def test_parse_extract_endpoint_with_fake_encoder(monkeypatch) -> None:
    import numpy as np

    from app.extraction.extractor import SkillExtractor

    class _ZeroEncoder:
        def encode(self, texts: list[str], *, normalize_embeddings: bool = True) -> np.ndarray:
            return np.zeros((len(texts), 4), dtype=np.float32)

    real_data_dir = Path(__file__).resolve().parents[2] / "data"
    monkeypatch.setenv("DATASET_PATH", str(real_data_dir))
    monkeypatch.setenv("INTERNAL_SERVICE_KEY", "")
    monkeypatch.setenv("AI_ENV", "development")
    get_settings.cache_clear()

    try:
        app = create_app()
        with TestClient(app) as client:
            app.state.extractor = SkillExtractor(
                dataset=app.state.dataset,
                encoder=_ZeroEncoder(),
            )
            resp = client.post(
                "/parse-extract",
                files={"file": ("resume.pdf", _sample_pdf(), "application/pdf")},
            )
            assert resp.status_code == 200
            body = resp.json()
            assert body["pageCount"] == 1
            assert "skills" in body["sectionsFound"]
            assert "experience" in body["sectionsFound"]
            ids = {c["skillId"] for c in body["candidates"] if c["type"] == "explicit"}
            assert {"python", "fastapi", "sql", "docker", "git"}.issubset(ids)
    finally:
        get_settings.cache_clear()
