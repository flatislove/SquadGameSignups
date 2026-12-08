from __future__ import annotations

from typing import Literal
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.communities.models import CommunityRole
from backend.app.domains.participants.models import Participant

ParticipantGender = Literal["male", "female", "unknown"]


def _normalize_gender(gender: str | None) -> ParticipantGender:
    if gender == "male":
        return "male"
    if gender == "female":
        return "female"
    return "unknown"


def _normalize_role(role: CommunityRole | str) -> str:
    return role.value if isinstance(role, CommunityRole) else str(role)


class ParticipantsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_by_community(self, community_id: UUID) -> list[Participant]:
        stmt = (
            select(Participant)
            .where(
                Participant.community_id == community_id,
                Participant.is_active.is_(True),
            )
            .order_by(Participant.created_at.asc(), Participant.id.asc())
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id_in_community(
        self,
        community_id: UUID,
        participant_id: UUID,
    ) -> Participant | None:
        stmt = select(Participant).where(
            Participant.id == participant_id,
            Participant.community_id == community_id,
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def create(
        self,
        community_id: UUID,
        name: str,
        role: CommunityRole | str = CommunityRole.MEMBER,
        gender: ParticipantGender | str | None = "unknown",
        telegram_username: str | None = None,
        telegram_id: int | None = None,
        user_id: UUID | None = None,
    ) -> Participant:
        item = Participant(
            id=uuid4(),
            community_id=community_id,
            user_id=user_id,
            name=name,
            role=_normalize_role(role),
            gender=_normalize_gender(gender),
            telegram_username=telegram_username,
            telegram_id=telegram_id,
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
        role: CommunityRole | str,
        gender: ParticipantGender | str | None,
        telegram_username: str | None,
        telegram_id: int | None,
    ) -> Participant:
        participant.name = name
        participant.role = _normalize_role(role)
        participant.gender = _normalize_gender(gender)
        participant.telegram_username = telegram_username
        participant.telegram_id = telegram_id
        await self._session.flush()
        await self._session.refresh(participant)
        return participant

    async def delete(self, participant: Participant) -> None:
        await self._session.delete(participant)
        await self._session.flush()