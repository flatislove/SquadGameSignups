from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette import status

logger = logging.getLogger(__name__)


class AppError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = status.HTTP_400_BAD_REQUEST,
        details: dict[str, Any] | list[Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = _normalize_error_code(code)
        self.message = _normalize_error_message(message)
        self.status_code = _normalize_status_code(status_code)
        self.details = details


class BadRequestError(AppError):
    def __init__(
        self,
        message: str = "Bad request",
        details: dict[str, Any] | list[Any] | None = None,
    ) -> None:
        super().__init__("BAD_REQUEST", message, status.HTTP_400_BAD_REQUEST, details)


class UnauthorizedError(AppError):
    def __init__(
        self,
        message: str = "Unauthorized",
        details: dict[str, Any] | list[Any] | None = None,
    ) -> None:
        super().__init__("UNAUTHORIZED", message, status.HTTP_401_UNAUTHORIZED, details)


class ForbiddenError(AppError):
    def __init__(
        self,
        message: str = "Forbidden",
        details: dict[str, Any] | list[Any] | None = None,
    ) -> None:
        super().__init__("FORBIDDEN", message, status.HTTP_403_FORBIDDEN, details)


class NotFoundError(AppError):
    def __init__(
        self,
        message: str = "Resource not found",
        details: dict[str, Any] | list[Any] | None = None,
    ) -> None:
        super().__init__("NOT_FOUND", message, status.HTTP_404_NOT_FOUND, details)


class ConflictError(AppError):
    def __init__(
        self,
        message: str = "Conflict",
        details: dict[str, Any] | list[Any] | None = None,
    ) -> None:
        super().__init__("CONFLICT", message, status.HTTP_409_CONFLICT, details)


def _normalize_error_code(code: str) -> str:
    cleaned = "_".join((code or "APP_ERROR").strip().upper().split())
    return cleaned or "APP_ERROR"


def _normalize_error_message(message: str) -> str:
    cleaned = " ".join((message or "").strip().split())
    return cleaned or "Unexpected error"


def _normalize_status_code(status_code: int) -> int:
    try:
        parsed = int(status_code)
    except (TypeError, ValueError):
        return status.HTTP_400_BAD_REQUEST
    return parsed if 400 <= parsed <= 599 else status.HTTP_400_BAD_REQUEST


def _sanitize_validation_errors(errors: list[Any]) -> list[dict[str, Any]]:
    sanitized: list[dict[str, Any]] = []
    for err in errors:
        if not isinstance(err, dict):
            continue
        item = dict(err)
        if "ctx" in item and isinstance(item["ctx"], dict):
            item["ctx"] = {
                k: (str(v) if isinstance(v, Exception) else v)
                for k, v in item["ctx"].items()
            }
        sanitized.append(item)
    return sanitized


def _error_payload(
    code: str,
    message: str,
    details: dict[str, Any] | list[Any] | None = None,
) -> dict[str, Any]:
    error_body: dict[str, Any] = {
        "code": _normalize_error_code(code),
        "message": _normalize_error_message(message),
    }
    if details is not None:
        error_body["details"] = details
    return {"error": error_body}


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        log_fn = logger.warning if exc.status_code < 500 else logger.error
        log_fn(
            "AppError on %s %s | code=%s status=%s message=%s",
            request.method,
            request.url.path,
            exc.code,
            exc.status_code,
            exc.message,
        )
        return JSONResponse(
            status_code=exc.status_code,
            content=_error_payload(exc.code, exc.message, exc.details),
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        sanitized_errors = _sanitize_validation_errors(list(exc.errors()))
        logger.warning(
            "RequestValidationError on %s %s | errors_count=%d",
            request.method,
            request.url.path,
            len(sanitized_errors),
        )
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content=_error_payload("VALIDATION_ERROR", "Invalid request payload", sanitized_errors),
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        logger.error(
            "Unhandled exception on %s %s: %s",
            request.method,
            request.url.path,
            exc,
            exc_info=True,
        )
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=_error_payload("INTERNAL_ERROR", "Internal server error"),
        )
