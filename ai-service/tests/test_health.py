from pathlib import Path

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app


def test_health_endpoint_returns_ok_and_request_id() -> None:
    app = create_app()
    client = TestClient(app)

    response = client.get("/health", headers={"X-Request-Id": "test-req-123"})

    assert response.status_code == 200
    assert response.headers["X-Request-Id"] == "test-req-123"
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "skillgraph-ai-service"
    assert "modelVersion" in body
    assert "scoringVersion" in body


def test_ready_endpoint_succeeds_when_dataset_loaded(monkeypatch) -> None:
    real_data_dir = Path(__file__).resolve().parents[2] / "data"
    monkeypatch.setenv("DATASET_PATH", str(real_data_dir))
    monkeypatch.setenv("AI_ENV", "development")
    get_settings.cache_clear()

    try:
        with TestClient(create_app()) as client:
            response = client.get("/ready")
            assert response.status_code == 200
            body = response.json()
            assert body["status"] == "ready"
            assert body["checks"]["datasetDirReadable"] is True
            assert body["checks"]["datasetLoaded"] is True
            assert body["datasetVersion"] == "1.0.0"
    finally:
        get_settings.cache_clear()


def test_ready_endpoint_returns_503_when_dataset_dir_missing(tmp_path: Path, monkeypatch) -> None:
    missing = tmp_path / "does-not-exist"
    monkeypatch.setenv("DATASET_PATH", str(missing))
    monkeypatch.setenv("AI_ENV", "development")
    get_settings.cache_clear()

    try:
        with TestClient(create_app()) as client:
            response = client.get("/ready")
            assert response.status_code == 503
            body = response.json()
            assert body["status"] == "not_ready"
            assert body["checks"]["datasetDirReadable"] is False
            assert body["checks"]["datasetLoaded"] is False
    finally:
        get_settings.cache_clear()


def test_error_response_uses_standard_envelope() -> None:
    client = TestClient(create_app())
    response = client.get("/nonexistent-route")
    assert response.status_code == 404
    body = response.json()
    assert "error" in body
    assert body["error"]["code"] == "HTTP_404"
    assert body["error"]["requestId"]
