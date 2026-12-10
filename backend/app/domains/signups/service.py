from decimal import Decimal
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.signups.repository import (
    SignupsRepository,
    TelegramGroupRole,
    normalize_telegram_role,
)
from backend.app.domains.signups.schemas import SignupGamePagePayload, SignupGroupGame

_DEFAULT_PLAYER_LIMIT = 18
_DEFAULT_ENTRY_FEE = Decimal("0.00")
_CLOSED_GAME_STATUSES = frozenset({"closed", "cancelled"})


def _is_admin_role(role: TelegramGroupRole | str | None) -> bool:
    normalized = normalize_telegram_role(role) if isinstance(role, str) else role
    return normalized in ("creator", "administrator")


async def _resolve_telegram_group_role(
    bot: Any | None,
    *,
    chat_id: int,
    tg_user_id: int,
) -> TelegramGroupRole | None:
    if bot is None:
        return None
    try:
        member = await bot.get_chat_member(chat_id=chat_id, user_id=tg_user_id)
    except Exception:
        return None

    member_status = getattr(member, "status", None)
    if member_status in ("creator", "administrator", "member", "restricted"):
        return normalize_telegram_role(member_status)
    return None


class SignupsService:
    def __init__(self, session: AsyncSession, bot: Any | None = None) -> None:
        self.session = session
        self.bot = bot
        self.repo = SignupsRepository(session)

    async def _resolve_preset(
        self,
        community_id: UUID,
        preset_id: UUID | None,
    ) -> dict[str, Any] | None:
        if preset_id is not None:
            row = (
                await self.session.execute(
                    text(
                        """
                        SELECT
                            id,
                            community_id,
                            default_player_limit,
                            default_entry_fee,
                            organizer_name,
                            payment_details
                        FROM public.community_game_presets
                        WHERE id = :preset_id AND community_id = :community_id
                        LIMIT 1
                        """
                    ),
                    {"preset_id": preset_id, "community_id": community_id},
                )
            ).mappings().first()
            if row is not None:
                return dict(row)

        row = (
            await self.session.execute(
                text(
                    """
                    SELECT
                        id,
                        community_id,
                        default_player_limit,
                        default_entry_fee,
                        organizer_name,
                        payment_details
                    FROM public.community_game_presets
                    WHERE community_id = :community_id
                    ORDER BY is_default DESC, created_at ASC
                    LIMIT 1
                    """
                ),
                {"community_id": community_id},
            )
        ).mappings().first()
        return dict(row) if row is not None else None

    @staticmethod
    def _extract_preset_fields(
        preset: dict[str, Any] | None,
    ) -> tuple[Decimal, int, str, str]:
        raw_fee = preset.get("default_entry_fee") if preset else None
        raw_limit = preset.get("default_player_limit") if preset else None
        organizer_name = str((preset.get("organizer_name") if preset else None) or "")
        payment_details = str((preset.get("payment_details") if preset else None) or "")

        entry_fee = Decimal(str(raw_fee)) if raw_fee is not None else _DEFAULT_ENTRY_FEE
        player_limit = int(raw_limit) if raw_limit is not None else _DEFAULT_PLAYER_LIMIT
        return entry_fee, player_limit, organizer_name, payment_details

    async def _require_community_admin(
        self,
        *,
        chat_id: int,
        actor_tg_user_id: int | None = None,
    ) -> None:
        resolved_role = (
            await _resolve_telegram_group_role(
                self.bot,
                chat_id=chat_id,
                tg_user_id=actor_tg_user_id,
            )
            if actor_tg_user_id is not None
            else None
        )
        if not _is_admin_role(resolved_role):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Недостаточно прав для выполнения действия",
            )

    async def get_available_games(
        self,
        *,
        community_id: UUID | None = None,
    ) -> list[SignupGroupGame]:
        target_ids = (
            [community_id]
            if community_id is not None
            else await self.repo.get_active_community_ids()
        )
        return await self.repo.list_available_games(target_ids)

    async def get_game_details(
        self,
        *,
        game_id: UUID,
        user_id: UUID,
        tg_user_id: int,
        telegram_username: str | None = None,
        display_name: str | None = None,
    ) -> SignupGamePagePayload:
        loaded = await self.repo.get_game_context(game_id)
        if not loaded:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Игра не найдена",
            )

        game, community, venue = loaded
        resolved_role = await _resolve_telegram_group_role(
            self.bot,
            chat_id=community.chat_id,
            tg_user_id=tg_user_id,
        )
        current_role: TelegramGroupRole | None = resolved_role

        if resolved_role is not None:
            player = await self.repo.get_or_create_player(
                community_id=community.id,
                user_id=user_id,
                telegram_id=tg_user_id,
                telegram_username=telegram_username,
                display_name=display_name or telegram_username or f"tg_{tg_user_id}",
                role=resolved_role,
            )
            current_role = normalize_telegram_role(player.role)
            await self.session.commit()

        preset = await self._resolve_preset(community.id, game.preset_id)
        entry_fee, player_limit, organizer_name, payment_details = self._extract_preset_fields(
            preset
        )

        signups = await self.repo.list_game_signups(game.id)
        game_dto = SignupGroupGame(
            id=game.id,
            title=game.title or community.title,
            community_name=community.title,
            venue_name=venue.name if venue else "Площадка не указана",
            game_date=game.game_date,
            start_time=game.start_time,
            end_time=game.end_time,
            entry_fee=entry_fee,
            organizer_name=organizer_name,
            payment_details=payment_details,
            player_limit=player_limit,
            signups_count=len(signups),
        )

        return SignupGamePagePayload(
            game=game_dto,
            signups=signups,
            current_tg_user_id=tg_user_id,
            current_player_role=current_role,
        )

    async def signup_for_game(
        self,
        *,
        game_id: UUID,
        user_id: UUID,
        tg_user_id: int,
        telegram_username: str | None,
        display_name: str,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Игра не найдена",
            )

        game, community, _ = loaded
        if game.status != "open":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Запись на эту игру закрыта",
            )

        role = await _resolve_telegram_group_role(
            self.bot,
            chat_id=community.chat_id,
            tg_user_id=tg_user_id,
        )

        player = await self.repo.get_or_create_player(
            community_id=community.id,
            user_id=user_id,
            telegram_id=tg_user_id,
            telegram_username=telegram_username,
            display_name=display_name,
            role=role,
        )

        existing = await self.repo.get_active_signup_by_player(game.id, player.id)
        if existing:
            await self.session.commit()
            return

        preset = await self._resolve_preset(community.id, game.preset_id)
        _, player_limit, _, _ = self._extract_preset_fields(preset)

        active_count = await self.repo.count_active_signups(game.id)
        if active_count >= player_limit:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Свободных мест больше нет",
            )

        await self.repo.create_signup(
            game_id=game.id,
            community_id=community.id,
            player_id=player.id,
        )
        await self.session.commit()

    async def cancel_signup(
        self,
        *,
        game_id: UUID,
        user_id: UUID,
        tg_user_id: int,
        telegram_username: str | None,
        display_name: str,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Игра не найдена",
            )

        game, community, _ = loaded
        if game.status in _CLOSED_GAME_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Изменение записи для завершённой или отменённой игры недоступно",
            )

        role = await _resolve_telegram_group_role(
            self.bot,
            chat_id=community.chat_id,
            tg_user_id=tg_user_id,
        )

        player = await self.repo.get_or_create_player(
            community_id=community.id,
            user_id=user_id,
            telegram_id=tg_user_id,
            telegram_username=telegram_username,
            display_name=display_name,
            role=role,
        )

        await self.repo.cancel_signup(game.id, player.id)
        await self.session.commit()

    async def add_player_to_game(
        self,
        *,
        game_id: UUID,
        player_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id, for_update=True)
        if not loaded:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Игра не найдена",
            )

        game, community, _ = loaded
        await self._require_community_admin(
            chat_id=community.chat_id,
            actor_tg_user_id=actor_tg_user_id,
        )

        player = await self.repo.get_community_player_by_id(
            community_id=community.id,
            player_id=player_id,
        )
        if not player:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Игрок не найден в сообществе",
            )

        existing = await self.repo.get_active_signup_by_player(game.id, player.id)
        if existing:
            await self.session.commit()
            return

        await self.repo.create_signup(
            game_id=game.id,
            community_id=community.id,
            player_id=player.id,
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
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Игра не найдена",
            )

        game, community, _ = loaded
        await self._require_community_admin(
            chat_id=community.chat_id,
            actor_tg_user_id=actor_tg_user_id,
        )

        signup = await self.repo.get_signup_by_id(game.id, signup_id)
        if not signup:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Запись участника не найдена",
            )

        await self.repo.cancel_signup(game.id, signup.player_id)
        await self.session.commit()

    async def mark_signup_paid(
        self,
        *,
        game_id: UUID,
        signup_id: UUID,
        actor_tg_user_id: int | None = None,
    ) -> None:
        loaded = await self.repo.get_game_context(game_id)
        if not loaded:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Игра не найдена",
            )

        game, community, _ = loaded
        await self._require_community_admin(
            chat_id=community.chat_id,
            actor_tg_user_id=actor_tg_user_id,
        )

        signup = await self.repo.get_signup_by_id(game.id, signup_id)
        if not signup:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Запись участника не найдена",
            )

        signup.payment_status = "approved"
        await self.session.commit()
