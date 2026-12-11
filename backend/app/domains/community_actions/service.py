from __future__ import annotations

import logging
import math
from typing import Any
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import AppError, NotFoundError
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.community_actions.repository import CommunityActionsRepository
from backend.app.domains.community_actions.schemas import (
    CommunityActionCreate,
    CommunityActionResponse,
    CommunityActionUpdate,
)

logger = logging.getLogger(__name__)


def _normalize_title(value: str | None) -> str:
    if not value:
        return ""
    return " ".join(value.strip().split())


def _validate_points(points: Any) -> float:
    if isinstance(points, bool) or points is None:
        raise AppError(
            "INVALID_ACTION_POINTS",
            "Некорректное значение баллов активности",
            status_code=422,
        )
    try:
        value = float(points)
    except (TypeError, ValueError) as exc:
        raise AppError(
            "INVALID_ACTION_POINTS",
            "Некорректное значение баллов активности",
            status_code=422,
        ) from exc
    if not math.isfinite(value):
        raise AppError(
            "INVALID_ACTION_POINTS",
            "Значение баллов должно быть конечным числом",
            status_code=422,
        )
    return round(value, 2)


class CommunityActionsService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.bot = bot
        self.repo = CommunityActionsRepository(session)
        self.communities_service = CommunitiesService(session, bot=bot)

    async def list_actions(
        self,
        community_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> list[CommunityActionResponse]:
        if not await self.repo.community_exists(community_id):
            raise NotFoundError("Группа не найдена")
        if actor_tg_user_id is not None:
            await self.communities_service.ensure_member(community_id, actor_tg_user_id)
        items = await self.repo.list_actions(community_id)
        return [CommunityActionResponse.model_validate(item) for item in items]

    async def create_action(
        self,
        payload: CommunityActionCreate,
        actor_tg_user_id: int | None = None,
    ) -> CommunityActionResponse:
        if not await self.repo.community_exists(payload.community_id):
            raise NotFoundError("Группа не найдена")
        if actor_tg_user_id is not None:
            await self.communities_service.ensure_manager(payload.community_id, actor_tg_user_id)

        title = _normalize_title(payload.title)
        if not title:
            raise AppError(
                "INVALID_ACTION_TITLE",
                "Название активности не может быть пустым",
                status_code=422,
            )

        points = _validate_points(payload.points)

        try:
            async with self.session.begin_nested():
                action = await self.repo.create_action(
                    community_id=payload.community_id,
                    title=title,
                    points=points,
                )
        except IntegrityError as exc:
            logger.warning(
                "Integrity error while creating community action in community_id=%s: %s",
                payload.community_id,
                exc,
            )
            raise AppError(
                "ACTION_CONFLICT",
                "Активность с такими параметрами уже существует",
                status_code=409,
            ) from exc

        await self.session.commit()
        await self.session.refresh(action)
        return CommunityActionResponse.model_validate(action)

    async def update_action(
        self,
        action_id: UUID,
        payload: CommunityActionUpdate,
        actor_tg_user_id: int | None = None,
    ) -> CommunityActionResponse:
        action = await self.repo.get_action(action_id)
        if not action:
            raise NotFoundError("Активность не найдена")

        if actor_tg_user_id is not None:
            await self.communities_service.ensure_manager(action.community_id, actor_tg_user_id)

        title: str | None = None
        if payload.title is not None:
            cleaned = _normalize_title(payload.title)
            if not cleaned:
                raise AppError(
                    "INVALID_ACTION_TITLE",
                    "Название активности не может быть пустым",
                    status_code=422,
                )
            title = cleaned

        points: float | None = None
        if payload.points is not None:
            points = _validate_points(payload.points)

        try:
            async with self.session.begin_nested():
                updated = await self.repo.update_action(
                    action,
                    title=title,
                    points=points,
                )
        except IntegrityError as exc:
            logger.warning(
                "Integrity error while updating community action_id=%s: %s",
                action_id,
                exc,
            )
            raise AppError(
                "ACTION_CONFLICT",
                "Не удалось обновить активность из-за конфликта данных",
                status_code=409,
            ) from exc

        await self.session.commit()
        await self.session.refresh(updated)
        return CommunityActionResponse.model_validate(updated)

    async def delete_action(
        self,
        action_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> None:
        action = await self.repo.get_action(action_id)
        if not action:
            raise NotFoundError("Активность не найдена")

        if actor_tg_user_id is not None:
            await self.communities_service.ensure_manager(action.community_id, actor_tg_user_id)

        try:
            async with self.session.begin_nested():
                await self.repo.delete_action(action)
        except IntegrityError as exc:
            logger.warning(
                "Integrity error while deleting community action_id=%s: %s",
                action_id,
                exc,
            )
            raise AppError(
                "ACTION_IN_USE",
                "Нельзя удалить активность, так как она уже используется в логах",
                status_code=409,
            ) from exc

        await self.session.commit()
