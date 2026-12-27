import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.requests import Request

from app.core.config import dataset_dir_exists, get_settings
from app.core.dataset import load_dataset
from app.core.logging import configure_logging
from app.core.security import RequestContextMiddleware
from app.routers.analysis import router as analysis_router
from app.routers.health import router as health_router
from app.routers.recommend import router as recommend_router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    configure_logging(settings.log_level)
    if (
        dataset_dir_exists(settings.resolved_dataset_path)
        and getattr(app.state, "dataset", None) is None
    ):
        try:
            app.state.dataset = load_dataset(settings.resolved_dataset_path)
            logging.getLogger("skillgraph.startup").info(
                "dataset loaded (version=%s, skills=%d, roles=%d)",
                app.state.dataset.dataset_version,
                len(app.state.dataset.skills),
                len(app.state.dataset.roles),
            )
        except Exception:
            logging.getLogger("skillgraph.startup").exception("failed to load dataset")
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="SkillGraph AI Service",
        version=settings.service_version,
        description="Stateless NLP parsing, extraction, matching, and recommendation service.",
        lifespan=lifespan,
    )

    app.add_middleware(RequestContextMiddleware)

    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        request_id = getattr(request.state, "request_id", None)
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": {
                    "code": f"HTTP_{exc.status_code}",
                    "message": str(exc.detail),
                    "details": None,
                    "requestId": request_id,
                }
            },
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        request_id = getattr(request.state, "request_id", None)
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Request validation failed.",
                    "details": exc.errors(),
                    "requestId": request_id,
                }
            },
        )

    app.include_router(health_router)
    app.include_router(analysis_router)
    app.include_router(recommend_router)
    return app


app = create_app()
