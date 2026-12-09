"""
ChronoGraph Enterprise FastAPI Entry Point.
Initializes Neon Postgres tables & Zilliz Hybrid Collection on boot,
and mounts `/internal/metrics` exclusively for internal Prometheus scraping.
"""
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router as v1_router
from app.core.config import logger
from app.core.telemetry import metrics_endpoint
from app.db.neon import init_neon_db
from app.db.zilliz import zilliz_store


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Initializing ChronoGraph Zero-Trust Backend...")
    try:
        await init_neon_db()
        zilliz_store.connect()
    except Exception as exc:
        logger.warning(f"Database boot check warning (offline/local mode): {exc}")
    yield
    logger.info("Shutting down ChronoGraph Backend.")


app = FastAPI(
    title="ChronoGraph Enterprise Engine",
    version="1.1.0-NIM",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

app.include_router(v1_router)


@app.get("/internal/metrics", include_in_schema=False)
def internal_prometheus_metrics():
    """Blocked from public internet by Nginx WAF (404); scraped only by internal Prometheus."""
    return metrics_endpoint()