from __future__ import annotations

from uuid import NAMESPACE_DNS, UUID, uuid5

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.auth.models import User


class AuthRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_tg_user_id(self, tg_user_id: int) -> User | None:
        stmt = select(User).where(User.tg_user_id == tg_user_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_id(self, user_id: UUID) -> User | None:
        stmt = select(User).where(User.id == user_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def upsert_from_telegram(
        self,
        *,
        tg_user_id: int,
        first_name: str,
        last_name: str | None,
        username: str | None,
    ) -> User:
        user = await self.get_by_tg_user_id(tg_user_id)
        if user is None:
            user = User(
                id=uuid5(NAMESPACE_DNS, f"tg-user:{tg_user_id}"),
                tg_user_id=tg_user_id,
                first_name=first_name,
                last_name=last_name,
                username=username,
                is_superuser=False,
            )
            self.session.add(user)
        else:
            user.first_name = first_name
            user.last_name = last_name
            user.username = username

        await self.session.flush()
        return user