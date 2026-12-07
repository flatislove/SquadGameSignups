from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.participants.models import Participant


class ParticipantsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_by_community(self, community_id: int) -> list[Participant]:
        stmt = (
            select(Participant)
            .where(
                Participant.community_id == community_id,
                Participant.is_active.is_(True),
            )
            .order_by(Participant.id.asc())
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id_in_community(
        self,
        community_id: int,
        participant_id: int,
    ) -> Participant | None:
        stmt = select(Participant).where(
            Participant.id == participant_id,
            Participant.community_id == community_id,
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def create(
        self,
        community_id: int,
        name: str,
        tg_user_id: int,
        user_id: int | None = None,
        telegram_username: str | None = None,
    ) -> Participant:
        item = Participant(
            community_id=community_id,
            user_id=user_id,
            telegram_id=tg_user_id,
            telegram_username=telegram_username,
            name=name,
            is_active=True,
        )
        self._session.add(item)
        await self._session.flush()
        await self._session.refresh(item)
        return item

    async def update(
        self,
        participant: Participant,
        name: str,
        tg_user_id: int,
    ) -> Participant:
        participant.name = name
        participant.telegram_id = tg_user_id
        await self._session.flush()
        await self._session.refresh(participant)
        return participant

    async def delete(self, participant: Participant) -> None:
        await self._session.delete(participant)
        await self._session.flush()