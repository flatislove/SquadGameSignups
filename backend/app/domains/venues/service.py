from __future__ import annotations

from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import AppError, ConflictError, NotFoundError
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.venues.models import Venue
from backend.app.domains.venues.repository import VenuesRepository
from backend.app.domains.venues.schemas import VenueCreateRequest, VenueUpdateRequest


class VenuesService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = VenuesRepository(session)
        self._communities = CommunitiesService(session)

    @staticmethod
    def _normalize_map_link(map_link: str | None) -> str | None:
        if map_link is None:
            return None
        cleaned = map_link.strip()
        return cleaned or None

    async def _get_venue_or_404(self, community_id: UUID, venue_id: UUID) -> Venue:
        venue = await self._repo.get_by_id_in_community(community_id, venue_id)
        if venue is None:
            raise NotFoundError("Venue not found")
        return venue

    async def list_venues(self, tg_user_id: int, community_id: UUID) -> list[Venue]:
        await self._communities.ensure_member(community_id, tg_user_id)
        return await self._repo.list_by_community(community_id)

    async def create_venue(
        self,
        tg_user_id: int,
        community_id: UUID,
        payload: VenueCreateRequest,
    ) -> Venue:
        await self._communities.get_community_or_404(community_id)
        await self._communities.ensure_manager(community_id, tg_user_id)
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
            await self._session.refresh(venue)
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
    ) -> Venue:
        await self._communities.get_community_or_404(community_id)
        await self._communities.ensure_manager(community_id, tg_user_id)
        venue = await self._get_venue_or_404(community_id, venue_id)

        target_name = venue.name
        if "name" in payload.model_fields_set:
            if payload.name is None:
                raise AppError(
                    "INVALID_VENUE_NAME",
                    "Venue name must not be empty",
                    status_code=422,
                )
            clean_name = payload.name.strip()
            if not clean_name:
                raise AppError(
                    "INVALID_VENUE_NAME",
                    "Venue name must not be empty",
                    status_code=422,
                )
            target_name = clean_name

        target_map_link = (
            self._normalize_map_link(payload.map_link)
            if "map_link" in payload.model_fields_set
            else venue.map_link
        )

        if target_name == venue.name and target_map_link == venue.map_link:
            return venue

        try:
            updated = await self._repo.update(
                venue=venue,
                name=target_name,
                map_link=target_map_link,
            )
            await self._session.commit()
            await self._session.refresh(updated)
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
        await self._communities.get_community_or_404(community_id)
        await self._communities.ensure_manager(community_id, tg_user_id)
        venue = await self._get_venue_or_404(community_id, venue_id)
        try:
            await self._repo.delete(venue)
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            raise ConflictError("Venue cannot be deleted because it is referenced") from exc
