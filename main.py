from __future__ import annotations

from contextlib import asynccontextmanager
import logging
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.core.errors import AppError
from backend.modules.groups.bot_handlers import handle_my_chat_member_update
from backend.registry import register_all_routers

logger = logging.getLogger(__name__)

ALLOWED_ORIGINS = [
    "https://flatislove.github.io",
]


def _to_ns(value: Any) -> Any:
    if isinstance(value, dict):
        return SimpleNamespace(**{k: _to_ns(v) for k, v in value.items()})
    if isinstance(value, list):
        return [_to_ns(item) for item in value]
    return value


@asynccontextmanager
async def lifespan(_: FastAPI):
    logger.info("Starting backend service")
    yield
    logger.info("Stopping backend service")


app = FastAPI(title="Volleyball Platform API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=[
        "Accept",
        "Content-Type",
        "X-User-Id",
        "X-Username",
        "X-First-Name",
        "X-Telegram-Init-Data",
    ],
)

register_all_routers(app)


@app.exception_handler(AppError)
async def app_error_handler(_: Request, exc: AppError) -> JSONResponse:
    return JSONResponse(status_code=exc.http_status, content={"detail": exc.detail})


@app.get("/health")
async def health() -> dict[str, bool]:
    return {"ok": True}


@app.post("/telegram/webhook")
async def telegram_webhook(request: Request) -> dict[str, bool]:
    data = await request.json()
    update_obj = _to_ns(data)
    if getattr(update_obj, "my_chat_member", None) is not None:
        await handle_my_chat_member_update(update_obj)
    return {"ok": True}


docs_dir = Path(__file__).resolve().parent / "docs"
if docs_dir.is_dir():
    app.mount("/", StaticFiles(directory=docs_dir, html=True), name="docs")