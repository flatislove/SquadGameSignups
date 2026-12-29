from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, time
from decimal import Decimal
import json
import logging
from typing import Any, TypeVar
from uuid import UUID

from aiogram import Bot
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.config import settings
from backend.app.core.errors import ConflictError, ForbiddenError, NotFoundError
from backend.app.db.session import Base
from backend.app.domains.communities.models import Community, CommunityRole
from backend.app.domains.communities.repository import CommunitiesRepository
from backend.app.domains.communities.schemas import (
    AccessibleCommunityResponse,
    CommunityCreateRequest,
    CommunityPolicySettings,
    CommunityPresetResponse,
    CommunityPresetUpsertRequest,
    CommunityUpdateRequest,
    PresetPolicySettings,
    TelegramGroupUpsertIn,
)
from backend.app.domains.communities.telegram_roles import resolve_community_role
from backend.app.domains.games.presets import (
    _PRESET_RETURNING_COLUMNS,
    _normalize_preset_row,
    list_community_presets,
)

logger = logging.getLogger(__name__)
ModelT = TypeVar("ModelT", bound=Base)


class CommunitiesService:
    def __init__(self, session: AsyncSession, bot: Bot | None = None) -> None:
        self.session = session
        self.repo = CommunitiesRepository(session)
        self.bot = bot

    @asynccontextmanager
    async def _bot_client(self):
        if self.bot is not None:
            yield self.bot
            return
        if not settings.bot_token:
            raise ForbiddenError("Bot token is not configured for role verification")
        bot_client = Bot(token=settings.bot_token)
        try:
            yield bot_client
        finally:
            await bot_client.session.close()

    async def get_community_or_404(self, community_id: UUID) -> Community:
        community = await self.repo.get_by_id(community_id)
        if community is None:
            raise NotFoundError("Community not found")
        return community

    async def _resolve_role_in_chat(
        self,
        *,
        chat_id: int,
        tg_user_id: int,
    ) -> CommunityRole | None:
        async with self._bot_client() as bot_client:
            return await resolve_community_role(
                bot_client,
                chat_id=chat_id,
                tg_user_id=tg_user_id,
            )

    async def _ensure_active_member_community(
        self,
        community_id: UUID,
        tg_user_id: int,
    ) -> tuple[Community, CommunityRole]:
        community = await self.get_community_or_404(community_id)
        if not community.is_active:
            raise ForbiddenError("Community is inactive")

        role = await self._resolve_role_in_chat(
            chat_id=community.chat_id,
            tg_user_id=tg_user_id,
        )
        if role is None:
            raise ForbiddenError("User is not a member of this community")

        await self.repo.sync_player_role_if_exists(community.id, tg_user_id, role)
        return community, role

    async def ensure_member(self, community_id: UUID, tg_user_id: int) -> CommunityRole:
        _, role = await self._ensure_active_member_community(community_id, tg_user_id)
        return role

    async def ensure_manager(self, community_id: UUID, tg_user_id: int) -> CommunityRole:
        role = await self.ensure_member(community_id, tg_user_id)
        if role not in {CommunityRole.CREATOR, CommunityRole.ADMINISTRATOR}:
            raise ForbiddenError("Insufficient community permissions")
        return role

    async def _flush_or_commit_and_refresh(self, instance: ModelT) -> ModelT:
        if self.session.in_transaction():
            await self.session.flush()
            await self.session.refresh(instance)
            return instance

        await self.session.commit()
        await self.session.refresh(instance)
        return instance

    @staticmethod
    def _coerce_community_settings(community: Community) -> dict[str, Any]:
        base = CommunityPolicySettings().model_dump()
        raw = getattr(community, "settings", None)
        if isinstance(raw, dict):
            base.update(raw)
        return base

    async def get_accessible_community_or_404(
        self,
        community_id: UUID,
        tg_user_id: int,
    ) -> AccessibleCommunityResponse:
        community, role = await self._ensure_active_member_community(community_id, tg_user_id)
        if not self.session.in_transaction():
            await self.session.commit()
        else:
            await self.session.flush()

        return AccessibleCommunityResponse(
            id=community.id,
            chat_id=community.chat_id,
            chat_type=community.chat_type,
            title=community.title,
            use_scoreboard=bool(getattr(community, "use_scoreboard", False)),
            settings=self._coerce_community_settings(community),
            is_active=community.is_active,
            created_at=community.created_at,
            updated_at=community.updated_at,
            role=role,
        )

    async def list_my_communities(self, tg_user_id: int) -> list[AccessibleCommunityResponse]:
        communities = await self.repo.list_active()
        if not communities:
            return []

        semaphore = asyncio.Semaphore(8)

        async def _check_with_bot(
            bot_client: Bot,
            comm: Community,
        ) -> tuple[Community, CommunityRole] | None:
            async with semaphore:
                try:
                    role = await resolve_community_role(
                        bot_client,
                        chat_id=comm.chat_id,
                        tg_user_id=tg_user_id,
                    )
                except Exception:
                    logger.warning(
                        "Failed to resolve role for tg_user_id=%s in chat_id=%s",
                        tg_user_id,
                        comm.chat_id,
                        exc_info=True,
                    )
                    return None

                if role is None:
                    return None
                return (comm, role)

        try:
            async with self._bot_client() as bot_client:
                results = await asyncio.gather(
                    *(_check_with_bot(bot_client, c) for c in communities)
                )
        except ForbiddenError:
            return []

        items: list[AccessibleCommunityResponse] = []
        for entry in results:
            if entry is None:
                continue
            comm, role = entry
            await self.repo.sync_player_role_if_exists(comm.id, tg_user_id, role)
            items.append(
                AccessibleCommunityResponse(
                    id=comm.id,
                    chat_id=comm.chat_id,
                    chat_type=comm.chat_type,
                    title=comm.title,
                    use_scoreboard=bool(getattr(comm, "use_scoreboard", False)),
                    settings=self._coerce_community_settings(comm),
                    is_active=comm.is_active,
                    created_at=comm.created_at,
                    updated_at=comm.updated_at,
                    role=role,
                )
            )

        if not self.session.in_transaction():
            await self.session.commit()
        else:
            await self.session.flush()
        return items

    async def create_community(
        self,
        tg_user_id: int,
        data: CommunityCreateRequest,
    ) -> Community:
        existing = await self.repo.get_by_chat_id(data.chat_id)
        if existing is not None:
            raise ConflictError("Community with this chat_id already exists")

        role = await self._resolve_role_in_chat(
            chat_id=data.chat_id,
            tg_user_id=tg_user_id,
        )
        if role not in {CommunityRole.CREATOR, CommunityRole.ADMINISTRATOR}:
            raise ForbiddenError("Only chat creator or administrator can register community")

        cleaned_title = data.title.strip() or f"Chat {data.chat_id}"
        cleaned_chat_type = data.chat_type.strip()
        normalized_settings = CommunityPolicySettings.model_validate(data.settings or {}).model_dump()

        try:
            community = await self.repo.create_community(
                chat_id=data.chat_id,
                title=cleaned_title,
                chat_type=cleaned_chat_type,
                use_scoreboard=bool(data.use_scoreboard),
            )
            await self.session.execute(
                text(
                    """
                    UPDATE public.communities
                    SET settings = CAST(:settings AS jsonb)
                    WHERE id = :community_id
                    """
                ),
                {
                    "community_id": community.id,
                    "settings": json.dumps(normalized_settings),
                },
            )
            return await self._flush_or_commit_and_refresh(community)
        except IntegrityError as exc:
            if self.session.in_transaction():
                await self.session.rollback()
            raise ConflictError("Community with this chat_id already exists") from exc

    async def update_community(
        self,
        tg_user_id: int,
        community_id: UUID,
        data: CommunityUpdateRequest,
    ) -> Community:
        community = await self.get_community_or_404(community_id)
        await self.ensure_manager(community_id, tg_user_id)

        cleaned_title: str | None = None
        if "title" in data.model_fields_set and data.title is not None:
            stripped = data.title.strip()
            if stripped:
                cleaned_title = stripped

        try:
            community = await self.repo.update_community(
                community,
                title=cleaned_title,
                use_scoreboard=data.use_scoreboard,
                is_active=data.is_active,
            )
            if "settings" in data.model_fields_set and data.settings is not None:
                merged = self._coerce_community_settings(community)
                merged.update(CommunityPolicySettings.model_validate(data.settings).model_dump())
                await self.session.execute(
                    text(
                        """
                        UPDATE public.communities
                        SET settings = CAST(:settings AS jsonb),
                            updated_at = timezone('utc'::text, now())
                        WHERE id = :community_id
                        """
                    ),
                    {
                        "community_id": community.id,
                        "settings": json.dumps(merged),
                    },
                )
            return await self._flush_or_commit_and_refresh(community)
        except IntegrityError as exc:
            if self.session.in_transaction():
                await self.session.rollback()
            raise ConflictError("Failed to update community") from exc

    async def upsert_from_telegram_chat(self, data: TelegramGroupUpsertIn) -> Community:
        title = data.title.strip() or f"Chat {data.telegram_chat_id}"
        chat_type = data.chat_type.strip()

        try:
            community = await self.repo.get_by_chat_id(data.telegram_chat_id)
            if community is None:
                community = await self.repo.create_community(
                    chat_id=data.telegram_chat_id,
                    title=title,
                    chat_type=chat_type,
                    is_active=True,
                )
            else:
                old_title = community.title
                community = await self.repo.update_telegram_chat(
                    community,
                    title=title,
                    chat_type=chat_type,
                    is_active=True,
                )
                if old_title != title:
                    logger.info(
                        "COMMUNITY_TITLE_UPDATED | community_id=%s chat_id=%s %r -> %r",
                        community.id,
                        data.telegram_chat_id,
                        old_title,
                        title,
                    )
            return await self._flush_or_commit_and_refresh(community)
        except IntegrityError as exc:
            if self.session.in_transaction():
                await self.session.rollback()
            raise ConflictError("Failed to upsert community from Telegram chat") from exc

    @staticmethod
    def _coerce_time(value: Any, fallback: time) -> time:
        if isinstance(value, time):
            return value
        if isinstance(value, datetime):
            return value.time()
        if isinstance(value, str):
            cleaned = value.strip()
            if cleaned:
                parts = cleaned.split(":")
                if len(parts) == 2:
                    cleaned = f"{cleaned}:00"
                return time.fromisoformat(cleaned)
        return fallback

    @classmethod
    def _build_preset_params(
        cls,
        community_id: UUID,
        payload: CommunityPresetUpsertRequest,
        preset_id: UUID | None = None,
    ) -> dict[str, Any]:
        preset_settings = PresetPolicySettings.model_validate(payload.settings or {}).model_dump()
        params: dict[str, Any] = {
            "community_id": community_id,
            "name": (payload.name or "Основной пресет").strip() or "Основной пресет",
            "default_player_limit": int(payload.default_player_limit),
            "default_entry_fee": Decimal(str(payload.default_entry_fee)).quantize(Decimal("0.01")),
            "default_start_time": cls._coerce_time(payload.default_start_time, time(19, 0)),
            "default_end_time": cls._coerce_time(payload.default_end_time, time(22, 0)),
            "default_venue_id": payload.default_venue_id,
            "game_day_weekday": payload.game_day_weekday,
            "organizer_name": (payload.organizer_name or "").strip(),
            "payment_details": (payload.payment_details or "").strip(),
            "settings": json.dumps(preset_settings),
            "is_default": bool(payload.is_default),
        }
        if preset_id is not None:
            params["preset_id"] = preset_id
        return params

    async def list_presets(
        self,
        community_id: UUID,
        tg_user_id: int,
    ) -> list[CommunityPresetResponse]:
        await self.ensure_member(community_id, tg_user_id)
        rows = await list_community_presets(self.session, community_id)
        return [CommunityPresetResponse.model_validate(item) for item in rows]

    async def create_preset(
        self,
        community_id: UUID,
        tg_user_id: int,
        payload: CommunityPresetUpsertRequest,
        idempotency_key: str | None = None,
    ) -> CommunityPresetResponse:
        _ = idempotency_key
        community = await self.get_community_or_404(community_id)
        await self.ensure_manager(community_id, tg_user_id)

        params = self._build_preset_params(community_id, payload)
        try:
            if params["is_default"]:
                await self.session.execute(
                    text(
                        "UPDATE public.community_game_presets SET is_default = false WHERE community_id = :community_id"
                    ),
                    {"community_id": community_id},
                )

            row = (
                await self.session.execute(
                    text(
                        f"""
                        INSERT INTO public.community_game_presets (
                            community_id,
                            name,
                            default_player_limit,
                            default_entry_fee,
                            default_start_time,
                            default_end_time,
                            default_venue_id,
                            game_day_weekday,
                            organizer_name,
                            payment_details,
                            settings,
                            is_default
                        )
                        VALUES (
                            :community_id,
                            :name,
                            :default_player_limit,
                            :default_entry_fee,
                            CAST(:default_start_time AS time),
                            CAST(:default_end_time AS time),
                            :default_venue_id,
                            :game_day_weekday,
                            :organizer_name,
                            :payment_details,
                            CAST(:settings AS jsonb),
                            :is_default
                        )
                        RETURNING {_PRESET_RETURNING_COLUMNS}
                        """
                    ),
                    params,
                )
            ).mappings().first()

            if row is None:
                raise NotFoundError("Failed to create preset")

            await self.session.commit()
            normalized = _normalize_preset_row(
                dict(row),
                use_scoreboard=bool(getattr(community, "use_scoreboard", False)),
            )
            return CommunityPresetResponse.model_validate(normalized)
        except IntegrityError as exc:
            if self.session.in_transaction():
                await self.session.rollback()
            raise ConflictError("Failed to create community preset") from exc

    async def update_preset(
        self,
        community_id: UUID,
        preset_id: UUID,
        tg_user_id: int,
        payload: CommunityPresetUpsertRequest,
        idempotency_key: str | None = None,
    ) -> CommunityPresetResponse:
        _ = idempotency_key
        community = await self.get_community_or_404(community_id)
        await self.ensure_manager(community_id, tg_user_id)

        params = self._build_preset_params(community_id, payload, preset_id=preset_id)
        try:
            if params["is_default"]:
                await self.session.execute(
                    text(
                        "UPDATE public.community_game_presets SET is_default = false WHERE community_id = :community_id"
                    ),
                    {"community_id": community_id},
                )

            row = (
                await self.session.execute(
                    text(
                        f"""
                        UPDATE public.community_game_presets
                        SET
                            name = :name,
                            default_player_limit = :default_player_limit,
                            default_entry_fee = :default_entry_fee,
                            default_start_time = CAST(:default_start_time AS time),
                            default_end_time = CAST(:default_end_time AS time),
                            default_venue_id = :default_venue_id,
                            game_day_weekday = :game_day_weekday,
                            organizer_name = :organizer_name,
                            payment_details = :payment_details,
                            settings = CAST(:settings AS jsonb),
                            is_default = :is_default,
                            updated_at = timezone('utc'::text, now())
                        WHERE id = :preset_id AND community_id = :community_id
                        RETURNING {_PRESET_RETURNING_COLUMNS}
                        """
                    ),
                    params,
                )
            ).mappings().first()

            if row is None:
                raise NotFoundError("Preset not found")

            await self.session.commit()
            normalized = _normalize_preset_row(
                dict(row),
                use_scoreboard=bool(getattr(community, "use_scoreboard", False)),
            )
            return CommunityPresetResponse.model_validate(normalized)
        except IntegrityError as exc:
            if self.session.in_transaction():
                await self.session.rollback()
            raise ConflictError("Failed to update community preset") from exc

    async def delete_preset(
        self,
        community_id: UUID,
        preset_id: UUID,
        tg_user_id: int,
    ) -> None:
        await self.get_community_or_404(community_id)
        await self.ensure_manager(community_id, tg_user_id)

        result = await self.session.execute(
            text(
                """
                DELETE FROM public.community_game_presets
                WHERE id = :preset_id AND community_id = :community_id
                RETURNING id
                """
            ),
            {"preset_id": preset_id, "community_id": community_id},
        )
        deleted_id = result.scalar_one_or_none()
        if deleted_id is None:
            raise NotFoundError("Preset not found")

        await self.session.commit()

    async def get_default_preset(
        self,
        community_id: UUID,
        tg_user_id: int,
    ) -> CommunityPresetResponse:
        await self.ensure_member(community_id, tg_user_id)
        preset = await self.repo.get_default_preset(community_id)
        if preset is None:
            raise NotFoundError("Default preset not found")
        if not self.session.in_transaction():
            await self.session.commit()
        else:
            await self.session.flush()
        return CommunityPresetResponse.model_validate(preset)

    async def upsert_default_preset(
        self,
        community_id: UUID,
        tg_user_id: int,
        payload: CommunityPresetUpsertRequest,
        idempotency_key: str | None = None,
    ) -> CommunityPresetResponse:
        _ = idempotency_key
        await self.get_community_or_404(community_id)
        await self.ensure_manager(community_id, tg_user_id)

        try:
            preset = await self.repo.upsert_default_preset(
                community_id,
                name=payload.name,
                default_player_limit=payload.default_player_limit,
                default_entry_fee=Decimal(str(payload.default_entry_fee)).quantize(Decimal("0.01")),
                default_start_time=self._coerce_time(payload.default_start_time, time(19, 0)),
                default_end_time=self._coerce_time(payload.default_end_time, time(22, 0)),
                default_venue_id=payload.default_venue_id,
                game_day_weekday=payload.game_day_weekday,
                organizer_name=payload.organizer_name,
                payment_details=payload.payment_details,
                use_scoreboard=bool(payload.use_scoreboard),
                is_default=bool(payload.is_default),
            )
            persisted = await self._flush_or_commit_and_refresh(preset)
            return CommunityPresetResponse.model_validate(persisted)
        except IntegrityError as exc:
            if self.session.in_transaction():
                await self.session.rollback()
            raise ConflictError("Failed to save community preset") from exc
