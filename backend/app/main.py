import logging
from fastapi.encoders import jsonable_encoder
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from app.config import get_settings
from app.db.database import Base, engine
from app.db import models  # noqa: F401 - ensure models are registered
from app.middleware import RateLimitMiddleware, RequestLoggingMiddleware
from app.api import (
    routes_auth,
    routes_profile,
    routes_company,
    routes_plan,
    routes_interview,
    routes_report,
    routes_gap,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)

settings = get_settings()

app = FastAPI(
    title="PlaceMentor API",
    description="AI-powered Campus Placement & Skill-Gap Mentor",
    version="0.1.0",
)

app.add_middleware(
    RateLimitMiddleware,
    window_seconds=settings.rate_limit_window_seconds,
    auth_limit=settings.auth_rate_limit_max,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        settings.frontend_origin,
        "https://feeding-meal-limitation-accuracy.trycloudflare.com",
        "https://surrey-introduce-coal-airports.trycloudflare.com",
    ],
    allow_origin_regex=r"https://.*\.trycloudflare\.com",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.exception_handler(Exception)
async def handle_unexpected_error(request, exc: Exception):
    request_id = getattr(request.state, "request_id", "unknown")
    logger.exception("Unhandled request error request_id=%s", request_id)
    return JSONResponse(
        status_code=500,
        content={"detail": "An unexpected server error occurred.", "request_id": request_id},
        headers={"X-Request-ID": request_id},
    )


@app.exception_handler(RequestValidationError)
async def handle_validation_error(request, exc: RequestValidationError):
    request_id = getattr(request.state, "request_id", "unknown")
    return JSONResponse(
        status_code=422,
        content={
            "detail": jsonable_encoder(exc.errors()),
            "request_id": request_id,
        },
        headers={"X-Request-ID": request_id},
    )


@app.on_event("startup")
def on_startup():
    Base.metadata.create_all(bind=engine)
    logger.info("Database tables ensured")
    # Initialize Chroma lazily-safe
    try:
        from app.db.chroma_client import get_company_collection

        get_company_collection()
        logger.info("ChromaDB collection ready")
    except Exception as e:
        logger.warning("ChromaDB init skipped/failed: %s", e)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "placementor-api",
        "env": settings.app_env,
    }


app.include_router(routes_auth.router)
app.include_router(routes_profile.router)
app.include_router(routes_company.router)
app.include_router(routes_gap.router)
app.include_router(routes_plan.router)
app.include_router(routes_plan.quiz_router)
app.include_router(routes_interview.router)
app.include_router(routes_report.router)
app.include_router(routes_report.chat_router)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
