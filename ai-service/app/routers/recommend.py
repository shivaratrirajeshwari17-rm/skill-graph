"""Internal FastAPI routers for career/resource/project recommendations and roadmaps."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.core.dataset import DatasetStore
from app.core.security import require_internal_service_key
from app.extraction.extractor import SkillExtractor
from app.recommend.engine import recommend_careers, recommend_projects, recommend_resources
from app.roadmap.planner import build_roadmap
from app.schemas import (
    CareerRecommendationsRequest,
    CareerRecommendationsResponse,
    ProjectRecommendationsRequest,
    ProjectRecommendationsResponse,
    ResourceRecommendationsRequest,
    ResourceRecommendationsResponse,
    RoadmapRequest,
    RoadmapResponse,
)

router = APIRouter(
    tags=["recommendations"],
    dependencies=[Depends(require_internal_service_key)],
)


def _get_dataset(request: Request) -> DatasetStore:
    dataset = getattr(request.app.state, "dataset", None)
    if dataset is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Dataset is not loaded.",
        )
    return dataset


def _get_encoder(request: Request):
    extractor = getattr(request.app.state, "extractor", None)
    if extractor is None:
        extractor = SkillExtractor(dataset=_get_dataset(request))
        request.app.state.extractor = extractor
    return extractor.encoder


@router.post("/recommend/careers", response_model=CareerRecommendationsResponse)
def post_recommend_careers(
    payload: CareerRecommendationsRequest,
    request: Request,
) -> CareerRecommendationsResponse:
    return recommend_careers(
        req=payload,
        dataset=_get_dataset(request),
        encoder=_get_encoder(request),
    )


@router.post("/recommend/resources", response_model=ResourceRecommendationsResponse)
def post_recommend_resources(
    payload: ResourceRecommendationsRequest,
    request: Request,
) -> ResourceRecommendationsResponse:
    return recommend_resources(
        req=payload,
        dataset=_get_dataset(request),
        encoder=_get_encoder(request),
    )


@router.post("/recommend/projects", response_model=ProjectRecommendationsResponse)
def post_recommend_projects(
    payload: ProjectRecommendationsRequest,
    request: Request,
) -> ProjectRecommendationsResponse:
    return recommend_projects(
        req=payload,
        dataset=_get_dataset(request),
    )


@router.post("/roadmap", response_model=RoadmapResponse)
def post_roadmap(
    payload: RoadmapRequest,
    request: Request,
) -> RoadmapResponse:
    dataset = _get_dataset(request)
    if payload.roleId not in dataset.roles_by_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Unknown roleId: {payload.roleId}",
        )
    return build_roadmap(
        req=payload,
        dataset=dataset,
        encoder=_get_encoder(request),
    )
