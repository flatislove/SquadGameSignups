from __future__ import annotations

from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ConflictError, ForbiddenError, NotFoundError
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.communities.telegram_roles import normalize_telegram_role
from backend.app.domains.participants.repository import ParticipantsRepository
from backend.app.domains.participants.schemas import (
    ParticipantCreateRequest,
    ParticipantUpdateRequest,
)


class ParticipantsService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = ParticipantsRepository(session)
        self._communities = CommunitiesService(session)

    async def _require_read_access(self, tg_user_id: int, community_id: UUID) -> None:
        await self._communities.get_accessible_community_or_404(community_id, tg_user_id)

    async def _require_manage_access(self, tg_user_id: int, community_id: UUID) -> None:
        community = await self._communities.get_accessible_community_or_404(
            community_id,
            tg_user_id,
        )
        role = getattr(community, "role", None)
        if role is not None and normalize_telegram_role(role) not in ("creator", "administrator"):
            raise ForbiddenError("Insufficient permissions to manage participants")

    async def list_participants(self, tg_user_id: int, community_id: UUID):
        await self._require_read_access(tg_user_id, community_id)
        return await self._repo.list_by_community(community_id)

    async def create_participant(
        self,
        tg_user_id: int,
        community_id: UUID,
        payload: ParticipantCreateRequest,
    ):
        await self._require_manage_access(tg_user_id, community_id)
        clean_name = payload.name.strip()
        try:
            item = await self._repo.create(
                community_id=community_id,
                name=clean_name,
                role=payload.role,
                gender=payload.gender,
                telegram_username=payload.telegram_username,
                telegram_id=payload.telegram_id,
            )
            await self._session.commit()
            return item
        except IntegrityError as exc:
            await self._session.rollback()
            raise ConflictError(
                "Participant with this Telegram ID already exists in community"
            ) from exc

    async def update_participant(
        self,
        tg_user_id: int,
        community_id: UUID,
        participant_id: UUID,
        payload: ParticipantUpdateRequest,
    ):
        await self._require_manage_access(tg_user_id, community_id)
        item = await self._repo.get_by_id_in_community(community_id, participant_id)
        if item is None:
            raise NotFoundError("Participant not found")
        clean_name = payload.name.strip()
        try:
            updated = await self._repo.update(
                participant=item,
                name=clean_name,
                role=payload.role,
                gender=payload.gender,
                telegram_username=payload.telegram_username,
                telegram_id=payload.telegram_id,
            )
            await self._session.commit()
            return updated
        except IntegrityError as exc:
            await self._session.rollback()
            raise ConflictError(
                "Participant with this Telegram ID already exists in community"
            ) from exc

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
            await self._repo.delete(item)
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            raise ConflictError(
                "Cannot delete participant due to existing references"
            ) from exc
