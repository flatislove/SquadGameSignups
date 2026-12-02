from __future__ import annotations

from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from backend.core.errors import AppError
from backend.registry import register_all_routers

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    logger.info("Starting backend service")
    yield
    logger.info("Stopping backend service")


app = FastAPI(title="Volleyball Platform API", lifespan=lifespan)
register_all_routers(app)


@app.exception_handler(AppError)
async def app_error_handler(_: Request, exc: AppError) -> JSONResponse:
    return JSONResponse(status_code=exc.http_status, content={"detail": exc.detail})


@app.get("/health")
async def health() -> dict[str, bool]:
    return {"ok": True}