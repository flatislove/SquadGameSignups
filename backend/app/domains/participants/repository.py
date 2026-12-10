from __future__ import annotations

import logging
from typing import Literal
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.time import utc_now
from backend.app.domains.communities.models import CommunityRole
from backend.app.domains.communities.telegram_roles import normalize_telegram_role
from backend.app.domains.participants.models import Participant

logger = logging.getLogger(__name__)

ParticipantGender = Literal["male", "female", "unknown"]

_ALLOWED_GENDERS = frozenset({"male", "female", "unknown"})


def _normalize_gender(gender: str | None) -> ParticipantGender:
    if isinstance(gender, str):
        cleaned = gender.strip().lower()
        if cleaned in _ALLOWED_GENDERS:
            return cleaned  # type: ignore[return-value]
    return "unknown"


def _normalize_role(role: CommunityRole | str | None) -> str:
    if role is None:
        return CommunityRole.MEMBER.value
    normalized = normalize_telegram_role(role)
    if normalized is not None:
        return normalized
    raw = role.value if isinstance(role, CommunityRole) else str(role).strip().lower()
    return raw or CommunityRole.MEMBER.value


def _normalize_username(username: str | None) -> str | None:
    if isinstance(username, str):
        cleaned = username.strip().lstrip("@").strip()
        return cleaned if cleaned else None
    return None


class ParticipantsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_by_community(
        self,
        community_id: UUID,
        *,
        include_inactive: bool = False,
    ) -> list[Participant]:
        stmt = select(Participant).where(Participant.community_id == community_id)
        if not include_inactive:
            stmt = stmt.where(Participant.is_active.is_(True))
        stmt = stmt.order_by(Participant.created_at.asc(), Participant.id.asc())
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
        is_active: bool = True,
    ) -> Participant:
        now = utc_now()
        clean_name = name.strip() or (f"Player {telegram_id}" if telegram_id else "Player")
        item = Participant(
            id=uuid4(),
            community_id=community_id,
            user_id=user_id,
            name=clean_name,
            role=_normalize_role(role),
            gender=_normalize_gender(gender),
            telegram_username=_normalize_username(telegram_username),
            telegram_id=telegram_id,
            is_active=is_active,
            created_at=now,
            updated_at=now,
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
        *,
        is_active: bool | None = None,
    ) -> Participant:
        clean_name = name.strip() or participant.name
        clean_role = _normalize_role(role)
        clean_gender = _normalize_gender(gender)
        clean_username = _normalize_username(telegram_username)

        changed = False
        if participant.name != clean_name:
            participant.name = clean_name
            changed = True
        if participant.role != clean_role:
            participant.role = clean_role
            changed = True
        if participant.gender != clean_gender:
            participant.gender = clean_gender
            changed = True
        if participant.telegram_username != clean_username:
            participant.telegram_username = clean_username
            changed = True
        if participant.telegram_id != telegram_id:
            participant.telegram_id = telegram_id
            changed = True
        if is_active is not None and participant.is_active != is_active:
            participant.is_active = is_active
            changed = True

        if changed and hasattr(participant, "updated_at"):
            participant.updated_at = utc_now()

        await self._session.flush()
        await self._session.refresh(participant)
        return participant

    async def delete(self, participant: Participant) -> None:
        await self._session.delete(participant)
        await self._session.flush()
