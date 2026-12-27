"""Internal FastAPI routers for resume parsing/extraction and deterministic gap analysis."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status

from app.config import MAX_PDF_BYTES, MODEL_VERSION
from app.core.dataset import DatasetStore
from app.core.security import require_internal_service_key
from app.extraction.extractor import SkillExtractor
from app.matching.scorer import analyze_role
from app.parsing.pdf_parser import PdfParseError, parse_pdf_bytes
from app.schemas import AnalyzeRequest, AnalyzeResponse, ParseExtractResponse

router = APIRouter(
    tags=["analysis"],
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


def _get_extractor(request: Request) -> SkillExtractor:
    extractor = getattr(request.app.state, "extractor", None)
    if extractor is None:
        dataset = _get_dataset(request)
        extractor = SkillExtractor(dataset=dataset)
        request.app.state.extractor = extractor
    return extractor


@router.post("/parse-extract", response_model=ParseExtractResponse)
async def parse_and_extract(
    request: Request,
    file: Annotated[UploadFile, File()],
) -> ParseExtractResponse:
    """Validate PDF in memory, parse layout/sections, and extract 3-tier skill candidates."""
    dataset = _get_dataset(request)
    # Read at most MAX_PDF_BYTES + 1 so oversized uploads fail without exhausting RAM
    raw_bytes = await file.read(MAX_PDF_BYTES + 1)
    await file.close()

    try:
        parsed = parse_pdf_bytes(raw_bytes, content_type=file.content_type)
    except PdfParseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    extractor = _get_extractor(request)
    candidates, excluded_count = extractor.extract(parsed.lines)

    return ParseExtractResponse(
        pageCount=parsed.page_count,
        layoutMode=parsed.layout_mode,  # type: ignore[arg-type]
        sectionsFound=parsed.sections_found,
        candidates=candidates,
        excludedNegatedOrAspirationalCount=excluded_count,
        datasetVersion=dataset.dataset_version,
        modelVersion=MODEL_VERSION,
    )


@router.post("/analyze", response_model=AnalyzeResponse)
def analyze(
    payload: AnalyzeRequest,
    request: Request,
) -> AnalyzeResponse:
    """Compute reproducible skill gap analysis using confirmed skills only."""
    dataset = _get_dataset(request)
    role = dataset.roles_by_id.get(payload.roleId)
    if role is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Unknown roleId: {payload.roleId}",
        )

    unknown_skills = [s.skillId for s in payload.skills if s.skillId not in dataset.skills_by_id]
    if unknown_skills:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Unknown skillId(s): {', '.join(sorted(set(unknown_skills)))}",
        )

    return analyze_role(
        role=role,
        user_skills_list=payload.skills,
        dataset=dataset,
        completed_or_described_core_projects=payload.completedOrDescribedCoreProjectCount,
    )
