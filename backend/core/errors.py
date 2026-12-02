from __future__ import annotations

from fastapi import HTTPException, status


class AppError(Exception):
    def __init__(self, detail: str, http_status: int = status.HTTP_400_BAD_REQUEST) -> None:
        super().__init__(detail)
        self.detail = detail
        self.http_status = http_status

    def to_http(self) -> HTTPException:
        return HTTPException(status_code=self.http_status, detail=self.detail)


class NotFoundError(AppError):
    def __init__(self, detail: str = "Not found") -> None:
        super().__init__(detail=detail, http_status=status.HTTP_404_NOT_FOUND)


class ForbiddenError(AppError):
    def __init__(self, detail: str = "Forbidden") -> None:
        super().__init__(detail=detail, http_status=status.HTTP_403_FORBIDDEN)


class ConflictError(AppError):
    def __init__(self, detail: str = "Conflict") -> None:
        super().__init__(detail=detail, http_status=status.HTTP_409_CONFLICT)


class ValidationError(AppError):
    def __init__(self, detail: str = "Invalid input") -> None:
        super().__init__(detail=detail, http_status=status.HTTP_422_UNPROCESSABLE_ENTITY)