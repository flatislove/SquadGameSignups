from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ForbiddenError, NotFoundError
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.venues.repository import VenuesRepository
from backend.app.domains.venues.schemas import VenueCreateRequest, VenueUpdateRequest

_MANAGEMENT_ROLES = {"owner", "admin", "moderator"}


class VenuesService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = VenuesRepository(session)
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
            raise ForbiddenError("Insufficient permissions to manage venues")

    async def list_venues(self, tg_user_id: int, community_id: int):
        await self._require_read_access(tg_user_id, community_id)
        return await self._repo.list_by_community(community_id)

    async def create_venue(
        self,
        tg_user_id: int,
        community_id: int,
        payload: VenueCreateRequest,
    ):
        await self._require_manage_access(tg_user_id, community_id)
        clean_name = payload.name.strip()
        clean_address = payload.address.strip() if payload.address else None
        clean_address = clean_address or None
        venue = await self._repo.create(
            community_id=community_id,
            name=clean_name,
            address=clean_address,
        )
        await self._session.commit()
        return venue

    async def update_venue(
        self,
        tg_user_id: int,
        community_id: int,
        venue_id: int,
        payload: VenueUpdateRequest,
    ):
        await self._require_manage_access(tg_user_id, community_id)
        venue = await self._repo.get_by_id_in_community(community_id, venue_id)
        if venue is None:
            raise NotFoundError("Venue not found")
        clean_name = payload.name.strip()
        clean_address = payload.address.strip() if payload.address else None
        clean_address = clean_address or None
        updated = await self._repo.update(
            venue=venue,
            name=clean_name,
            address=clean_address,
        )
        await self._session.commit()
        return updated

    async def delete_venue(
        self,
        tg_user_id: int,
        community_id: int,
        venue_id: int,
    ) -> None:
        await self._require_manage_access(tg_user_id, community_id)
        venue = await self._repo.get_by_id_in_community(community_id, venue_id)
        if venue is None:
            raise NotFoundError("Venue not found")
        await self._repo.delete(venue)
        await self._session.commit()