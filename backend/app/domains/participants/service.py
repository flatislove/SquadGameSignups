from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ForbiddenError, NotFoundError
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.participants.repository import ParticipantsRepository
from backend.app.domains.participants.schemas import (
    ParticipantCreateRequest,
    ParticipantUpdateRequest,
)

_MANAGEMENT_ROLES = {"owner", "admin", "moderator"}


class ParticipantsService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = ParticipantsRepository(session)
        self._communities = CommunitiesService(session)

    async def _require_read_access(self, tg_user_id: int, community_id: int) -> None:
        await self._communities.get_accessible_community_or_404(community_id, tg_user_id)

    async def _require_manage_access(self, tg_user_id: int, community_id: int) -> None:
        community = await self._communities.get_accessible_community_or_404(
            community_id,
            tg_user_id,
        )
        role = getattr(community, "role", None)
        if role is not None and role not in _MANAGEMENT_ROLES:
            raise ForbiddenError("Insufficient permissions to manage participants")

    async def list_participants(self, tg_user_id: int, community_id: int):
        await self._require_read_access(tg_user_id, community_id)
        return await self._repo.list_by_community(community_id)

    async def create_participant(
        self,
        tg_user_id: int,
        community_id: int,
        payload: ParticipantCreateRequest,
    ):
        await self._require_manage_access(tg_user_id, community_id)
        clean_name = payload.name.strip()
        item = await self._repo.create(
            community_id=community_id,
            name=clean_name,
            tg_user_id=payload.tg_user_id,
        )
        await self._session.commit()
        return item

    async def update_participant(
        self,
        tg_user_id: int,
        community_id: int,
        participant_id: int,
        payload: ParticipantUpdateRequest,
    ):
        await self._require_manage_access(tg_user_id, community_id)
        item = await self._repo.get_by_id_in_community(community_id, participant_id)
        if item is None:
            raise NotFoundError("Participant not found")
        clean_name = payload.name.strip()
        updated = await self._repo.update(
            participant=item,
            name=clean_name,
            tg_user_id=payload.tg_user_id,
        )
        await self._session.commit()
        return updated

    async def delete_participant(
        self,
        tg_user_id: int,
        community_id: int,
        participant_id: int,
    ) -> None:
        await self._require_manage_access(tg_user_id, community_id)
        item = await self._repo.get_by_id_in_community(community_id, participant_id)
        if item is None:
            raise NotFoundError("Participant not found")
        await self._repo.delete(item)
        await self._session.commit()