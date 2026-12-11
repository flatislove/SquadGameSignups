from __future__ import annotations

from datetime import time
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.time import utc_now
from backend.app.domains.communities.models import (
    Community,
    CommunityGamePreset,
    CommunityRole,
)
from backend.app.domains.players.models import Player


class CommunitiesRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, community_id: UUID) -> Community | None:
        stmt = select(Community).where(Community.id == community_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_chat_id(self, chat_id: int) -> Community | None:
        stmt = select(Community).where(Community.chat_id == chat_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_active(self) -> list[Community]:
        stmt = (
            select(Community)
            .where(Community.is_active.is_(True))
            .order_by(Community.created_at.asc(), Community.id.asc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def create_community(
        self,
        *,
        id: UUID | None = None,
        chat_id: int,
        title: str,
        chat_type: str = "group",
        is_active: bool = True,
    ) -> Community:
        now = utc_now()
        clean_title = title.strip() or f"Chat {chat_id}"
        clean_chat_type = chat_type.strip() or "group"
        community = Community(
            id=id if id is not None else uuid4(),
            chat_id=chat_id,
            chat_type=clean_chat_type,
            title=clean_title,
            is_active=is_active,
            created_at=now,
            updated_at=now,
        )
        self.session.add(community)
        await self.session.flush()
        return community

    async def update_community(
        self,
        community: Community,
        *,
        title: str | None = None,
        is_active: bool | None = None,
    ) -> Community:
        changed = False
        if title is not None:
            clean_title = title.strip()
            if clean_title and community.title != clean_title:
                community.title = clean_title
                changed = True
        if is_active is not None and community.is_active != is_active:
            community.is_active = is_active
            changed = True
        if changed and hasattr(community, "updated_at"):
            community.updated_at = utc_now()
        await self.session.flush()
        return community

    async def update_telegram_chat(
        self,
        community: Community,
        *,
        title: str,
        chat_type: str,
        is_active: bool = True,
    ) -> Community:
        clean_title = title.strip() or f"Chat {community.chat_id}"
        clean_chat_type = chat_type.strip() or community.chat_type
        community.title = clean_title
        community.chat_type = clean_chat_type
        community.is_active = is_active
        if hasattr(community, "updated_at"):
            community.updated_at = utc_now()
        await self.session.flush()
        return community

    async def sync_player_role_if_exists(
        self,
        community_id: UUID,
        tg_user_id: int,
        role: CommunityRole,
    ) -> None:
        stmt = (
            select(Player)
            .where(
                Player.community_id == community_id,
                Player.telegram_id == tg_user_id,
            )
            .order_by(Player.created_at.asc(), Player.id.asc())
        )
        player = (await self.session.execute(stmt)).scalars().first()
        if player is not None and player.role != role.value:
            player.role = role.value
            if hasattr(player, "updated_at"):
                player.updated_at = utc_now()
            await self.session.flush()

    async def get_default_preset(self, community_id: UUID) -> CommunityGamePreset | None:
        stmt = (
            select(CommunityGamePreset)
            .where(CommunityGamePreset.community_id == community_id)
            .order_by(
                CommunityGamePreset.is_default.desc(),
                CommunityGamePreset.updated_at.desc(),
                CommunityGamePreset.created_at.desc(),
            )
            .limit(1)
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def upsert_default_preset(
        self,
        community_id: UUID,
        *,
        name: str = "Основной пресет",
        default_player_limit: int = 18,
        default_entry_fee: Decimal = Decimal("0.00"),
        default_start_time: time | None = time(19, 0),
        default_end_time: time | None = time(22, 0),
        default_venue_id: UUID | None = None,
        game_day_weekday: int | None = None,
        organizer_name: str = "",
        payment_details: str = "",
        use_scoreboard: bool = False,
        settings: dict[str, Any] | None = None,
        is_default: bool = True,
    ) -> CommunityGamePreset:
        now = utc_now()
        clean_name = name.strip() or "Основной пресет"
        clean_organizer = organizer_name.strip()
        clean_payment = payment_details.strip()
        merged_settings: dict[str, Any] = dict(settings or {})
        merged_settings["use_scoreboard"] = bool(use_scoreboard)

        preset = await self.get_default_preset(community_id)
        if preset is None:
            preset = CommunityGamePreset(
                id=uuid4(),
                community_id=community_id,
                name=clean_name,
                default_player_limit=default_player_limit,
                default_entry_fee=default_entry_fee,
                default_start_time=default_start_time,
                default_end_time=default_end_time,
                default_venue_id=default_venue_id,
                game_day_weekday=game_day_weekday,
                organizer_name=clean_organizer,
                payment_details=clean_payment,
                use_scoreboard=bool(use_scoreboard),
                settings=merged_settings,
                is_default=bool(is_default),
                created_at=now,
                updated_at=now,
            )
            self.session.add(preset)
        else:
            preset.name = clean_name
            preset.default_player_limit = default_player_limit
            preset.default_entry_fee = default_entry_fee
            preset.default_start_time = default_start_time
            preset.default_end_time = default_end_time
            preset.default_venue_id = default_venue_id
            preset.game_day_weekday = game_day_weekday
            preset.organizer_name = clean_organizer
            preset.payment_details = clean_payment
            preset.use_scoreboard = bool(use_scoreboard)
            preset.settings = merged_settings
            preset.is_default = bool(is_default)
            preset.updated_at = now

        await self.session.flush()
        return preset
