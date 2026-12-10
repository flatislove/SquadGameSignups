from __future__ import annotations

from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import AppError, ConflictError, ForbiddenError, NotFoundError
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.communities.telegram_roles import (
    is_admin_telegram_role,
    normalize_telegram_role,
)
from backend.app.domains.venues.repository import VenuesRepository
from backend.app.domains.venues.schemas import VenueCreateRequest, VenueUpdateRequest


class VenuesService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = VenuesRepository(session)
        self._communities = CommunitiesService(session)

    async def _require_read_access(self, tg_user_id: int, community_id: UUID) -> None:
        await self._communities.get_accessible_community_or_404(community_id, tg_user_id)

    async def _require_manage_access(self, tg_user_id: int, community_id: UUID) -> None:
        community = await self._communities.get_accessible_community_or_404(
            community_id,
            tg_user_id,
        )
        role = getattr(community, "role", None)
        if not is_admin_telegram_role(normalize_telegram_role(role)):
            raise ForbiddenError("Insufficient permissions to manage venues")

    @staticmethod
    def _normalize_map_link(map_link: str | None) -> str | None:
        if not map_link:
            return None
        cleaned = map_link.strip()
        return cleaned or None

    async def list_venues(self, tg_user_id: int, community_id: UUID):
        await self._require_read_access(tg_user_id, community_id)
        return await self._repo.list_by_community(community_id)

    async def create_venue(
        self,
        tg_user_id: int,
        community_id: UUID,
        payload: VenueCreateRequest,
    ):
        await self._require_manage_access(tg_user_id, community_id)
        clean_name = payload.name.strip()
        if not clean_name:
            raise AppError(
                "INVALID_VENUE_NAME",
                "Venue name must not be empty",
                status_code=422,
            )
        clean_map_link = self._normalize_map_link(payload.map_link)
        try:
            venue = await self._repo.create(
                community_id=community_id,
                name=clean_name,
                map_link=clean_map_link,
            )
            await self._session.commit()
            return venue
        except IntegrityError as exc:
            await self._session.rollback()
            raise ConflictError("Venue already exists") from exc

    async def update_venue(
        self,
        tg_user_id: int,
        community_id: UUID,
        venue_id: UUID,
        payload: VenueUpdateRequest,
    ):
        await self._require_manage_access(tg_user_id, community_id)
        venue = await self._repo.get_by_id_in_community(community_id, venue_id)
        if venue is None:
            raise NotFoundError("Venue not found")
        clean_name = payload.name.strip()
        if not clean_name:
            raise AppError(
                "INVALID_VENUE_NAME",
                "Venue name must not be empty",
                status_code=422,
            )
        clean_map_link = self._normalize_map_link(payload.map_link)
        try:
            updated = await self._repo.update(
                venue=venue,
                name=clean_name,
                map_link=clean_map_link,
            )
            await self._session.commit()
            return updated
        except IntegrityError as exc:
            await self._session.rollback()
            raise ConflictError("Venue already exists") from exc

    async def delete_venue(
        self,
        tg_user_id: int,
        community_id: UUID,
        venue_id: UUID,
    ) -> None:
        await self._require_manage_access(tg_user_id, community_id)
        venue = await self._repo.get_by_id_in_community(community_id, venue_id)
        if venue is None:
            raise NotFoundError("Venue not found")
        await self._repo.delete(venue)
        await self._session.commit()
