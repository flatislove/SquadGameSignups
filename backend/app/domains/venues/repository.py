from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.venues.models import Venue


class VenuesRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_by_community(self, community_id: int) -> list[Venue]:
        stmt = (
            select(Venue)
            .where(Venue.community_id == community_id)
            .order_by(Venue.id.asc())
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id_in_community(
        self,
        community_id: int,
        venue_id: int,
    ) -> Venue | None:
        stmt = select(Venue).where(
            Venue.id == venue_id,
            Venue.community_id == community_id,
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def create(
        self,
        community_id: int,
        name: str,
        address: str | None,
    ) -> Venue:
        venue = Venue(
            community_id=community_id,
            name=name,
            address=address,
        )
        self._session.add(venue)
        await self._session.flush()
        await self._session.refresh(venue)
        return venue

    async def update(
        self,
        venue: Venue,
        name: str,
        address: str | None,
    ) -> Venue:
        venue.name = name
        venue.address = address
        await self._session.flush()
        await self._session.refresh(venue)
        return venue

    async def delete(self, venue: Venue) -> None:
        await self._session.delete(venue)
        await self._session.flush()