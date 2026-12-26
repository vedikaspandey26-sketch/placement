import logging
import math
import time
import uuid
from collections.abc import Callable

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.responses import Response

logger = logging.getLogger(__name__)

AUTH_PATHS = {
    "/api/auth/login",
    "/api/auth/signup",
    "/api/auth/guest",
}


class FixedWindowRateLimiter:
    def __init__(self, window_seconds: int, auth_limit: int, general_limit: int = 120):
        self.window_seconds = max(1, window_seconds)
        self.auth_limit = max(1, auth_limit)
        self.general_limit = max(self.auth_limit, general_limit)
        self._windows: dict[tuple[str, str], tuple[int, float]] = {}
        self._last_prune = time.monotonic()

    def check(self, client: str, bucket: str, now: float | None = None) -> tuple[bool, int]:
        current = time.monotonic() if now is None else now
        key = (client, bucket)
        count, started_at = self._windows.get(key, (0, current))
        if current - started_at >= self.window_seconds:
            count, started_at = 0, current

        limit = self.auth_limit if bucket in AUTH_PATHS else self.general_limit
        if count >= limit:
            retry_after = max(1, math.ceil(self.window_seconds - (current - started_at)))
            self._windows[key] = (count, started_at)
            return False, retry_after

        self._windows[key] = (count + 1, started_at)
        if current - self._last_prune >= self.window_seconds:
            self._windows = {
                entry_key: entry
                for entry_key, entry in self._windows.items()
                if current - entry[1] < self.window_seconds
            }
            self._last_prune = current
        return True, 0


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(
        self,
        app,
        window_seconds: int,
        auth_limit: int,
        general_limit: int = 120,
    ):
        super().__init__(app)
        self.limiter = FixedWindowRateLimiter(window_seconds, auth_limit, general_limit)

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        if request.method == "OPTIONS" or not request.url.path.startswith("/api/"):
            return await call_next(request)

        bucket = request.url.path if request.url.path in AUTH_PATHS else "api"
        client = request.client.host if request.client else "unknown"
        allowed, retry_after = self.limiter.check(client, bucket)
        if not allowed:
            return JSONResponse(
                status_code=429,
                content={"detail": "Too many requests. Please try again shortly."},
                headers={"Retry-After": str(retry_after)},
            )
        return await call_next(request)


class RequestLoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        request_id = uuid.uuid4().hex
        request.state.request_id = request_id
        started_at = time.perf_counter()
        status_code = 500
        try:
            response = await call_next(request)
            status_code = response.status_code
            response.headers["X-Request-ID"] = request_id
            return response
        finally:
            duration_ms = (time.perf_counter() - started_at) * 1000
            log = logger.warning if status_code >= 400 else logger.info
            log(
                "request_id=%s method=%s path=%s status=%s duration_ms=%.1f",
                request_id,
                request.method,
                request.url.path,
                status_code,
                duration_ms,
            )
