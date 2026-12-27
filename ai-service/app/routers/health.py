from fastapi import APIRouter, Request, Response, status
from pydantic import BaseModel

from app.core.config import dataset_dir_exists, get_settings

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    modelVersion: str
    scoringVersion: str
    datasetVersion: str | None = None


class ReadinessChecks(BaseModel):
    datasetDirReadable: bool
    datasetLoaded: bool
    serviceKeyConfigured: bool


class ReadyResponse(BaseModel):
    status: str
    service: str
    datasetVersion: str | None = None
    checks: ReadinessChecks


@router.get("/health", response_model=HealthResponse)
def health(request: Request) -> HealthResponse:
    settings = get_settings()
    dataset = getattr(request.app.state, "dataset", None)
    return HealthResponse(
        status="ok",
        service=settings.service_name,
        version=settings.service_version,
        modelVersion=settings.model_version,
        scoringVersion=settings.scoring_version,
        datasetVersion=dataset.dataset_version if dataset is not None else None,
    )


@router.get("/ready", response_model=ReadyResponse)
def ready(request: Request, response: Response) -> ReadyResponse:
    settings = get_settings()
    dataset = getattr(request.app.state, "dataset", None)
    dataset_ok = dataset_dir_exists(settings.resolved_dataset_path)
    dataset_loaded = dataset is not None
    key_ok = bool(settings.internal_service_key) or not settings.is_production
    all_ok = dataset_ok and dataset_loaded and key_ok
    if not all_ok:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return ReadyResponse(
        status="ready" if all_ok else "not_ready",
        service=settings.service_name,
        datasetVersion=dataset.dataset_version if dataset is not None else None,
        checks=ReadinessChecks(
            datasetDirReadable=dataset_ok,
            datasetLoaded=dataset_loaded,
            serviceKeyConfigured=key_ok,
        ),
    )
