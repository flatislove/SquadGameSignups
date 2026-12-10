from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import BadRequestError, ConflictError, ForbiddenError, NotFoundError
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.communities.telegram_roles import is_admin_telegram_role
from backend.app.domains.participants.repository import ParticipantsRepository
from backend.app.domains.participants.schemas import (
    ParticipantCreateRequest,
    ParticipantResponse,
    ParticipantUpdateRequest,
)

logger = logging.getLogger(__name__)


class ParticipantsService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self._session = session
        self._repo = ParticipantsRepository(session)
        self._bot = bot
        self._communities = CommunitiesService(session, bot=bot)

    async def _require_read_access(self, tg_user_id: int, community_id: UUID) -> None:
        await self._communities.get_accessible_community_or_404(community_id, tg_user_id)

    async def _require_manage_access(self, tg_user_id: int, community_id: UUID) -> None:
        community = await self._communities.get_accessible_community_or_404(
            community_id,
            tg_user_id,
        )
        role = getattr(community, "role", None)
        if role is not None and not is_admin_telegram_role(role):
            raise ForbiddenError("Insufficient permissions to manage participants")

    async def list_participants(
        self,
        tg_user_id: int,
        community_id: UUID,
        *,
        include_inactive: bool = False,
    ) -> list[ParticipantResponse]:
        await self._require_read_access(tg_user_id, community_id)
        items = await self._repo.list_by_community(
            community_id,
            include_inactive=include_inactive,
        )
        return [ParticipantResponse.model_validate(item) for item in items]

    async def create_participant(
        self,
        tg_user_id: int,
        community_id: UUID,
        payload: ParticipantCreateRequest,
    ) -> ParticipantResponse:
        await self._require_manage_access(tg_user_id, community_id)
        clean_name = payload.name.strip()
        if not clean_name:
            raise BadRequestError("Participant name cannot be blank")

        clean_username = (
            payload.telegram_username.lstrip("@").strip()
            if payload.telegram_username
            else None
        ) or None

        try:
            async with self._session.begin_nested():
                item = await self._repo.create(
                    community_id=community_id,
                    name=clean_name,
                    role=payload.role,
                    gender=payload.gender,
                    telegram_username=clean_username,
                    telegram_id=payload.telegram_id,
                )
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            logger.warning(
                "IntegrityError creating participant in community_id=%s by tg_user_id=%s",
                community_id,
                tg_user_id,
                exc_info=True,
            )
            raise ConflictError(
                "Participant with this Telegram ID already exists in community"
            ) from exc

        await self._session.refresh(item)
        return ParticipantResponse.model_validate(item)

    async def update_participant(
        self,
        tg_user_id: int,
        community_id: UUID,
        participant_id: UUID,
        payload: ParticipantUpdateRequest,
    ) -> ParticipantResponse:
        await self._require_manage_access(tg_user_id, community_id)
        item = await self._repo.get_by_id_in_community(community_id, participant_id)
        if item is None:
            raise NotFoundError("Participant not found")

        clean_name = payload.name.strip() if payload.name is not None else item.name
        if not clean_name or not clean_name.strip():
            raise BadRequestError("Participant name cannot be blank")

        clean_username = (
            payload.telegram_username.lstrip("@").strip()
            if payload.telegram_username is not None
            else item.telegram_username
        ) or None

        try:
            async with self._session.begin_nested():
                updated = await self._repo.update(
                    participant=item,
                    name=clean_name.strip(),
                    role=payload.role if payload.role is not None else item.role,
                    gender=payload.gender if payload.gender is not None else item.gender,
                    telegram_username=clean_username,
                    telegram_id=(
                        payload.telegram_id
                        if payload.telegram_id is not None
                        else item.telegram_id
                    ),
                )
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            logger.warning(
                "IntegrityError updating participant_id=%s in community_id=%s",
                participant_id,
                community_id,
                exc_info=True,
            )
            raise ConflictError(
                "Participant with this Telegram ID already exists in community"
            ) from exc

        await self._session.refresh(updated)
        return ParticipantResponse.model_validate(updated)

    async def delete_participant(
        self,
        tg_user_id: int,
        community_id: UUID,
        participant_id: UUID,
    ) -> None:
        await self._require_manage_access(tg_user_id, community_id)
        item = await self._repo.get_by_id_in_community(community_id, participant_id)
        if item is None:
            raise NotFoundError("Participant not found")
        try:
            async with self._session.begin_nested():
                await self._repo.delete(item)
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            logger.warning(
                "IntegrityError deleting participant_id=%s in community_id=%s",
                participant_id,
                community_id,
                exc_info=True,
            )
            raise ConflictError(
                "Cannot delete participant due to existing references"
            ) from exc
