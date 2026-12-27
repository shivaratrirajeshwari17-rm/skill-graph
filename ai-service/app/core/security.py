import hmac
import re
import time
import uuid
from collections.abc import Awaitable, Callable

from fastapi import Header, HTTPException, Request, Response, status
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import get_settings

REQUEST_ID_HEADER = "X-Request-Id"
SERVICE_KEY_HEADER = "X-Internal-Service-Key"
_SAFE_REQUEST_ID = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")


class RequestContextMiddleware(BaseHTTPMiddleware):
    """Attach/propagate X-Request-Id and emit minimal structured access logs."""

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        incoming_id = request.headers.get(REQUEST_ID_HEADER, "")
        request_id = incoming_id if _SAFE_REQUEST_ID.match(incoming_id) else str(uuid.uuid4())
        request.state.request_id = request_id

        start = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - start) * 1000, 2)

        response.headers[REQUEST_ID_HEADER] = request_id
        # Log metadata only (never query strings, bodies, headers, or resume text)
        import logging

        logging.getLogger("skillgraph.http").info(
            "request completed",
            extra={
                "request_id": request_id,
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            },
        )
        return response


def require_internal_service_key(
    x_internal_service_key: str | None = Header(default=None, alias=SERVICE_KEY_HEADER),
) -> None:
    """Protect internal endpoints so only Express can call FastAPI."""
    settings = get_settings()
    if not settings.internal_service_key:
        if settings.is_production:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Service key is not configured.",
            )
        return
    if not x_internal_service_key or not hmac.compare_digest(
        x_internal_service_key, settings.internal_service_key
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid internal service key.",
        )
