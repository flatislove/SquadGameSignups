from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import ConflictError, ForbiddenError, NotFoundError
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.games.models import SignupStatus
from backend.app.domains.signups.repository import SignupsRepository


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
    ) -> None:
        self.session = session
        self.bot = bot
        self.repo = SignupsRepository(session)
        self.communities_service = CommunitiesService(session, bot=bot)
        self._on_promote_reserve = on_promote_reserve
        self._get_player_limit = get_player_limit
        self._count_confirmed = count_confirmed
        self._create_signup_with_status = create_signup_with_status

    async def _require_community_admin(
        self,
        *,
        community_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> None:
        if actor_tg_user_id is None:
            raise ForbiddenError("Недостаточно прав для выполнения действия")
        await self.communities_service.ensure_manager(community_id, actor_tg_user_id)

    async def add_player_to_game(
        self,
        *,
        game_id: UUID,
        player_id: UUID,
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

        player_limit = (
            await self._get_player_limit(game, community.id)
            if self._get_player_limit
            else 18
        )
        confirmed_count = (
            await self._count_confirmed(game.id)
            if self._count_confirmed
            else 0
        )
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
            )
        else:
            await self.repo.create_signup(
                game_id=game.id,
                community_id=community.id,
                player_id=player.id,
                signup_status=target_status,
            )
        await self.session.commit()

    async def remove_signup_entry(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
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

        was_confirmed = (
            getattr(signup, "signup_status", None) == SignupStatus.CONFIRMED.value
        )

        await self.repo.cancel_signup(game.id, signup.player_id)
        if self._on_promote_reserve:
            await self._on_promote_reserve(
                game=game,
                community=community,
                was_confirmed=was_confirmed,
            )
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

        if signup_status not in {SignupStatus.CONFIRMED.value, SignupStatus.RESERVE.value}:
            raise ConflictError("Статус записи может быть только 'confirmed' или 'reserve'")

        was_confirmed = signup.signup_status == SignupStatus.CONFIRMED.value
        await self.repo.update_signup_status(game.id, signup_id, signup_status)
        if was_confirmed and signup_status == SignupStatus.RESERVE.value and self._on_promote_reserve:
            await self._on_promote_reserve(
                game=game,
                community=community,
                was_confirmed=True,
            )
        await self.session.commit()
