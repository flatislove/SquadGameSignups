from __future__ import annotations

import json
import logging
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ConflictError, ForbiddenError, NotFoundError
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.games.models import SignupStatus
from backend.app.domains.games.presets import resolve_community_preset
from backend.app.domains.signups.formatters import parse_int_or_default
from backend.app.domains.signups.models import SignupKind
from backend.app.domains.signups.repository import SignupsRepository

logger = logging.getLogger(__name__)


class SignupAdminService:
    def __init__(
        self,
        session: AsyncSession,
        bot: Any | None = None,
        *,
        on_promote_reserve: Any | None = None,
        get_player_limit: Any | None = None,
        count_confirmed: Any | None = None,
        create_signup_with_status: Any | None = None,
        on_signups_changed: Any | None = None,
    ) -> None:
        self.session = session
        self.bot = bot
        self.repo = SignupsRepository(session)
        self.communities_service = CommunitiesService(session, bot=bot)
        self._on_promote_reserve = on_promote_reserve
        self._get_player_limit = get_player_limit
        self._count_confirmed = count_confirmed
        self._create_signup_with_status = create_signup_with_status
        self._on_signups_changed = on_signups_changed

    async def _require_community_admin(
        self,
        *,
        community_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> None:
        if actor_tg_user_id is None:
            raise ForbiddenError("Недостаточно прав для выполнения действия")
        await self.communities_service.ensure_manager(community_id, actor_tg_user_id)

    async def _get_signup_counts(self, game_id: UUID) -> tuple[int, int]:
        signups = await self.repo.list_game_signups(game_id)
        confirmed = sum(
            1
            for item in signups
            if getattr(item, "signup_status", None) == SignupStatus.CONFIRMED.value
        )
        reserve = sum(
            1
            for item in signups
            if getattr(item, "signup_status", None) == SignupStatus.RESERVE.value
        )
        return confirmed, reserve

    async def _get_wildcard_limit(self, game: Any, community_id: UUID) -> int:
        preset = await resolve_community_preset(
            self.session,
            community_id,
            game.preset_id,
            raise_if_missing=False,
        )
        preset_settings = dict((preset.get("settings") if preset else None) or {})
        override = getattr(game, "settings_override", None)
        if isinstance(override, dict):
            preset_settings.update(override)
        player_limit = parse_int_or_default(
            preset.get("default_player_limit") if preset else None,
            18,
        )
        wildcard_slots = parse_int_or_default(preset_settings.get("wildcard_slots"), 0)
        return min(max(0, wildcard_slots), max(0, player_limit - 1))

    async def _notify_signups_changed(
        self,
        *,
        game_id: UUID,
        before_counts: tuple[int, int],
        after_counts: tuple[int, int],
    ) -> None:
        if before_counts == after_counts:
            return

        if self._on_signups_changed is not None:
            await self._on_signups_changed(
                game_id=game_id,
                before_counts=before_counts,
                after_counts=after_counts,
            )
            return

        confirmed_count, reserve_count = after_counts
        payload = {
            "game_id": str(game_id),
            "confirmed_count": confirmed_count,
            "reserve_count": reserve_count,
        }
        try:
            async with self.session.begin_nested():
                await self.session.execute(
                    text("""
                        INSERT INTO public.outbox_events (
                            event_type,
                            aggregate_type,
                            aggregate_id,
                            payload,
                            status,
                            next_retry_at
                        )
                        VALUES (
                            'announcement.refresh',
                            'game',
                            CAST(:game_id AS uuid),
                            CAST(:payload AS jsonb),
                            'pending',
                            timezone('utc'::text, now())
                        )
                    """),
                    {
                        "game_id": str(game_id),
                        "payload": json.dumps(payload),
                    },
                )
        except Exception:
            logger.warning(
                "Не удалось записать announcement.refresh в outbox_events для игры %s",
                game_id,
                exc_info=True,
            )

    async def add_player_to_game(
        self,
        *,
        game_id: UUID,
        player_id: UUID,
        signup_kind: str = SignupKind.MEMBER.value,
        signup_status: str | None = None,
        assign_wildcard: bool = False,
        actor_tg_user_id: int | None = None,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, _ = loaded
        await self._require_community_admin(
            community_id=community.id,
            actor_tg_user_id=actor_tg_user_id,
        )

        player = await self.repo.get_community_player_by_id(
            community_id=community.id,
            player_id=player_id,
        )
        if not player:
            raise NotFoundError("Игрок не найден в сообществе")

        existing = await self.repo.get_active_signup_by_player(game.id, player.id)
        if existing:
            await self.session.commit()
            return

        before_counts = await self._get_signup_counts(game.id)
        wildcard_status = getattr(SignupStatus, "WILDCARD", SignupStatus.CONFIRMED).value

        if assign_wildcard or signup_status == wildcard_status:
            wildcard_limit = await self._get_wildcard_limit(game, community.id)
            if wildcard_limit <= 0:
                raise ConflictError("В этой игре не настроены слоты Wild Card")
            occupied_wildcards = await self.repo.count_wildcard_signups(game.id)
            if occupied_wildcards >= wildcard_limit:
                raise ConflictError("Все слоты Wild Card уже заняты")
            target_status = wildcard_status
        elif signup_status:
            target_status = signup_status
        else:
            player_limit = (
                await self._get_player_limit(game, community.id)
                if self._get_player_limit
                else 18
            )
            confirmed_count, _ = before_counts
            target_status = (
                SignupStatus.RESERVE.value
                if confirmed_count >= player_limit
                else SignupStatus.CONFIRMED.value
            )

        if self._create_signup_with_status:
            await self._create_signup_with_status(
                game_id=game.id,
                community_id=community.id,
                player_id=player.id,
                target_status=target_status,
                signup_kind=signup_kind,
            )
        else:
            await self.repo.create_signup(
                game_id=game.id,
                community_id=community.id,
                player_id=player.id,
                signup_kind=signup_kind,
                signup_status=target_status,
            )

        after_counts = await self._get_signup_counts(game.id)
        await self._notify_signups_changed(
            game_id=game.id,
            before_counts=before_counts,
            after_counts=after_counts,
        )
        await self.session.commit()

    async def remove_signup_entry(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        reject_plus_one: bool = False,
        actor_tg_user_id: int | None = None,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, _ = loaded
        await self._require_community_admin(
            community_id=community.id,
            actor_tg_user_id=actor_tg_user_id,
        )

        signup = await self.repo.get_signup_by_id(game.id, signup_id)
        if not signup:
            raise NotFoundError("Запись участника не найдена")

        before_counts = await self._get_signup_counts(game.id)
        was_confirmed = (
            getattr(signup, "signup_status", None) == SignupStatus.CONFIRMED.value
        )
        is_plus_one = (
            getattr(signup, "signup_kind", None) == SignupKind.GUEST_PLUS_ONE.value
            or getattr(signup, "signup_status", None) == SignupStatus.SUGGESTED.value
        )

        if reject_plus_one and is_plus_one and hasattr(self.repo, "delete_signup"):
            await self.repo.delete_signup(game.id, signup.id)
        else:
            await self.repo.cancel_signup(game.id, signup.player_id)

        if self._on_promote_reserve and was_confirmed:
            await self._on_promote_reserve(
                game=game,
                community=community,
                was_confirmed=True,
            )

        after_counts = await self._get_signup_counts(game.id)
        await self._notify_signups_changed(
            game_id=game.id,
            before_counts=before_counts,
            after_counts=after_counts,
        )
        await self.session.commit()

    async def set_skip_next_promotion(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        skip_next_promotion: bool,
        actor_tg_user_id: int | None = None,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, _ = loaded
        await self._require_community_admin(
            community_id=community.id,
            actor_tg_user_id=actor_tg_user_id,
        )

        signup = await self.repo.get_signup_by_id(game.id, signup_id)
        if not signup:
            raise NotFoundError("Запись участника не найдена")

        await self.repo.set_skip_next_promotion(game.id, signup_id, skip_next_promotion)
        await self.session.commit()

    async def change_signup_status(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        signup_status: str,
        actor_tg_user_id: int | None = None,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise NotFoundError("Игра не найдена")

        game, community, _ = loaded
        await self._require_community_admin(
            community_id=community.id,
            actor_tg_user_id=actor_tg_user_id,
        )

        signup = await self.repo.get_signup_by_id(game.id, signup_id)
        if not signup:
            raise NotFoundError("Запись участника не найдена")

        if signup.signup_status == SignupStatus.CANCELLED.value:
            raise ConflictError("Нельзя изменить статус отменённой записи")

        normalized_status = str(signup_status or "").strip().lower()
        allowed_statuses = {
            SignupStatus.CONFIRMED.value,
            SignupStatus.RESERVE.value,
            SignupStatus.SUGGESTED.value,
            SignupStatus.CANCELLED.value,
        }
        for attr in ("WILDCARD", "PENDING_APPROVAL", "PENDING_PAYMENT"):
            enum_val = getattr(SignupStatus, attr, None)
            if enum_val is not None:
                allowed_statuses.add(enum_val.value)

        if normalized_status not in allowed_statuses:
            raise ConflictError("Недопустимый статус записи")

        wildcard_status = getattr(SignupStatus, "WILDCARD", None)
        if wildcard_status is not None and normalized_status == wildcard_status.value:
            wildcard_limit = await self._get_wildcard_limit(game, community.id)
            if wildcard_limit <= 0:
                raise ConflictError("В этой игре не настроены слоты Wild Card")
            occupied_wildcards = await self.repo.count_wildcard_signups(game.id)
            already_wildcard = signup.signup_status == wildcard_status.value
            if not already_wildcard and occupied_wildcards >= wildcard_limit:
                raise ConflictError("Все слоты Wild Card уже заняты")

        before_counts = await self._get_signup_counts(game.id)
        was_confirmed = signup.signup_status == SignupStatus.CONFIRMED.value

        if normalized_status == SignupStatus.CANCELLED.value:
            await self.repo.cancel_signup(game.id, signup.player_id)
        else:
            await self.repo.update_signup_status(game.id, signup_id, normalized_status)

        if was_confirmed and normalized_status in {
            SignupStatus.RESERVE.value,
            SignupStatus.SUGGESTED.value,
            SignupStatus.CANCELLED.value,
        } and self._on_promote_reserve:
            await self._on_promote_reserve(
                game=game,
                community=community,
                was_confirmed=True,
            )

        after_counts = await self._get_signup_counts(game.id)
        await self._notify_signups_changed(
            game_id=game.id,
            before_counts=before_counts,
            after_counts=after_counts,
        )
        await self.session.commit()
