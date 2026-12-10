from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.time import utc_now
from backend.app.domains.venues.models import Venue


class VenuesRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_by_community(self, community_id: UUID) -> list[Venue]:
        stmt = (
            select(Venue)
            .where(
                Venue.community_id == community_id,
                Venue.is_active.is_(True),
            )
            .order_by(Venue.created_at.asc(), Venue.id.asc())
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id_in_community(
        self,
        community_id: UUID,
        venue_id: UUID,
    ) -> Venue | None:
        stmt = select(Venue).where(
            Venue.id == venue_id,
            Venue.community_id == community_id,
            Venue.is_active.is_(True),
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def create(
        self,
        community_id: UUID,
        name: str,
        map_link: str | None,
    ) -> Venue:
        venue = Venue(
            community_id=community_id,
            name=name.strip(),
            map_link=map_link.strip() if map_link is not None else None,
            is_active=True,
        )
        self._session.add(venue)
        await self._session.flush()
        await self._session.refresh(venue)
        return venue

    async def update(
        self,
        venue: Venue,
        name: str,
        map_link: str | None,
    ) -> Venue:
        venue.name = name.strip()
        venue.map_link = map_link.strip() if map_link is not None else None
        if hasattr(venue, "updated_at"):
            venue.updated_at = utc_now()
        await self._session.flush()
        await self._session.refresh(venue)
        return venue

    async def delete(self, venue: Venue) -> None:
        venue.is_active = False
        if hasattr(venue, "updated_at"):
            venue.updated_at = utc_now()
        await self._session.flush()
