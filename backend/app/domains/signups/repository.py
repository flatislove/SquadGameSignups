from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import cast, func, null, select, update
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.time import utc_now
from backend.app.domains.communities.telegram_roles import (
    TelegramGroupRole,
    normalize_telegram_role,
)
from backend.app.domains.games.models import GameStatus, PaymentStatus, SignupStatus
from backend.app.domains.games.presets import load_presets_by_community
from backend.app.domains.signups.formatters import (
    parse_decimal_or_default,
    parse_int_or_default,
)
from backend.app.domains.signups.models import (
    CommunityReadModel,
    GameReadModel,
    GameSignupModel,
    PlayerReadModel,
    SignupKind,
    UserReadModel,
    VenueReadModel,
)
from backend.app.domains.signups.schemas import SignupGroupGame, SignupParticipant

_DEFAULT_PLAYER_LIMIT = 18
_DEFAULT_ENTRY_FEE = Decimal("0.00")
_PAID_LIKE_VALUES = frozenset(
    value
    for value in (
        PaymentStatus.APPROVED.value,
        getattr(PaymentStatus, "WAIVED", PaymentStatus.APPROVED).value,
        getattr(PaymentStatus, "DEPOSIT", PaymentStatus.APPROVED).value,
    )
)


class SignupsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_or_create_user_by_telegram_id(self, tg_user_id: int) -> UserReadModel:
        stmt = select(UserReadModel).where(UserReadModel.telegram_id == tg_user_id)
        user = (await self.session.execute(stmt)).scalar_one_or_none()
        if user is not None:
            return user

        user = UserReadModel(
            telegram_id=tg_user_id,
            username=None,
            first_name=None,
        )
        try:
            async with self.session.begin_nested():
                self.session.add(user)
                await self.session.flush()
            return user
        except IntegrityError:
            user = (await self.session.execute(stmt)).scalar_one()
            return user

    async def get_active_community_ids(self) -> list[UUID]:
        stmt = select(CommunityReadModel.id).where(CommunityReadModel.is_active.is_(True))
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def get_community_player_by_id(
        self,
        *,
        community_id: UUID,
        player_id: UUID,
    ) -> PlayerReadModel | None:
        stmt = select(PlayerReadModel).where(
            PlayerReadModel.community_id == community_id,
            PlayerReadModel.id == player_id,
            PlayerReadModel.is_active.is_(True),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_or_create_player(
        self,
        *,
        community_id: UUID,
        user_id: UUID,
        telegram_id: int,
        telegram_username: str | None,
        display_name: str,
        role: TelegramGroupRole | str | None = None,
    ) -> PlayerReadModel:
        normalized_role = normalize_telegram_role(role) or "member"
        clean_name = display_name.strip() or f"tg_{telegram_id}"
        clean_username = telegram_username.strip() if telegram_username is not None else None
        now = utc_now()

        stmt = select(PlayerReadModel).where(
            PlayerReadModel.community_id == community_id,
            PlayerReadModel.user_id == user_id,
        )
        player = (await self.session.execute(stmt)).scalar_one_or_none()
        if player is not None:
            changed = False
            if role is not None and player.role != normalized_role:
                player.role = normalized_role
                changed = True
            if telegram_id and player.telegram_id != telegram_id:
                player.telegram_id = telegram_id
                changed = True
            if telegram_username is not None and player.telegram_username != clean_username:
                player.telegram_username = clean_username
                changed = True
            if not player.is_active:
                player.is_active = True
                changed = True
            if changed:
                player.updated_at = now
                await self.session.flush()
            return player

        player = PlayerReadModel(
            id=uuid4(),
            community_id=community_id,
            user_id=user_id,
            telegram_id=telegram_id,
            telegram_username=clean_username,
            name=clean_name,
            role=normalized_role,
            is_active=True,
            created_at=now,
            updated_at=now,
        )
        try:
            async with self.session.begin_nested():
                self.session.add(player)
                await self.session.flush()
            return player
        except IntegrityError:
            existing = (await self.session.execute(stmt)).scalar_one_or_none()
            if existing is not None:
                return existing
            if telegram_id:
                by_tg_stmt = select(PlayerReadModel).where(
                    PlayerReadModel.community_id == community_id,
                    PlayerReadModel.telegram_id == telegram_id,
                )
                existing_by_tg = (await self.session.execute(by_tg_stmt)).scalar_one_or_none()
                if existing_by_tg is not None:
                    return existing_by_tg
            raise

    async def list_available_games(self, community_ids: list[UUID]) -> list[SignupGroupGame]:
        if not community_ids:
            return []

        unique_community_ids = list(dict.fromkeys(community_ids))
        wildcard_status = getattr(SignupStatus, "WILDCARD", SignupStatus.CONFIRMED).value
        active_count_subq = (
            select(
                GameSignupModel.game_id,
                func.count(GameSignupModel.id).label("signups_count"),
            )
            .where(
                GameSignupModel.signup_status.in_(
                    (
                        SignupStatus.CONFIRMED.value,
                        SignupStatus.RESERVE.value,
                        wildcard_status,
                    )
                )
            )
            .group_by(GameSignupModel.game_id)
            .subquery()
        )

        stmt = (
            select(
                GameReadModel.id,
                GameReadModel.community_id,
                GameReadModel.preset_id,
                GameReadModel.title,
                CommunityReadModel.title.label("community_name"),
                func.coalesce(VenueReadModel.name, "Площадка не указана").label("venue_name"),
                GameReadModel.game_date,
                GameReadModel.start_time,
                GameReadModel.end_time,
                func.coalesce(active_count_subq.c.signups_count, 0).label("signups_count"),
            )
            .select_from(GameReadModel)
            .join(CommunityReadModel, CommunityReadModel.id == GameReadModel.community_id)
            .outerjoin(VenueReadModel, VenueReadModel.id == GameReadModel.venue_id)
            .outerjoin(active_count_subq, active_count_subq.c.game_id == GameReadModel.id)
            .where(
                GameReadModel.community_id.in_(unique_community_ids),
                GameReadModel.status == GameStatus.OPEN.value,
            )
            .order_by(GameReadModel.game_date.asc(), GameReadModel.start_time.asc())
        )

        rows = (await self.session.execute(stmt)).mappings().all()
        presets_by_id, default_presets_by_community = await load_presets_by_community(
            self.session,
            unique_community_ids,
        )

        items: list[SignupGroupGame] = []
        for row in rows:
            preset = None
            if row["preset_id"] is not None:
                preset = presets_by_id.get(row["preset_id"])
            if preset is None:
                preset = default_presets_by_community.get(row["community_id"])

            raw_fee = preset.get("default_entry_fee") if preset else None
            raw_limit = preset.get("default_player_limit") if preset else None
            preset_settings = (preset.get("settings") if preset else None) or {}
            wildcard_slots = parse_int_or_default(preset_settings.get("wildcard_slots"), 0)
            organizer_name = str((preset.get("organizer_name") if preset else None) or "").strip()
            payment_details = str((preset.get("payment_details") if preset else None) or "").strip()

            entry_fee = parse_decimal_or_default(raw_fee, _DEFAULT_ENTRY_FEE)
            player_limit = parse_int_or_default(raw_limit, _DEFAULT_PLAYER_LIMIT)
            if wildcard_slots >= player_limit:
                wildcard_slots = max(0, player_limit - 1)

            items.append(
                SignupGroupGame.model_validate(
                    {
                        "id": row["id"],
                        "title": row["title"],
                        "community_name": row["community_name"],
                        "venue_name": row["venue_name"],
                        "game_date": row["game_date"],
                        "start_time": row["start_time"],
                        "end_time": row["end_time"],
                        "entry_fee": entry_fee,
                        "organizer_name": organizer_name,
                        "payment_details": payment_details,
                        "player_limit": player_limit,
                        "wildcard_slots": wildcard_slots,
                        "signups_count": int(row["signups_count"] or 0),
                    }
                )
            )
        return items

    async def get_game_context(
        self,
        game_id: UUID,
        *,
        for_update: bool = False,
    ) -> tuple[GameReadModel, CommunityReadModel, VenueReadModel | None] | None:
        stmt = (
            select(GameReadModel, CommunityReadModel, VenueReadModel)
            .select_from(GameReadModel)
            .join(CommunityReadModel, CommunityReadModel.id == GameReadModel.community_id)
            .outerjoin(VenueReadModel, VenueReadModel.id == GameReadModel.venue_id)
            .where(GameReadModel.id == game_id)
        )
        if for_update:
            stmt = stmt.with_for_update(of=GameReadModel)

        row = (await self.session.execute(stmt)).first()
        if not row:
            return None
        return row[0], row[1], row[2]

    async def list_game_signups(self, game_id: UUID) -> list[SignupParticipant]:
        suggester_col = (
            GameSignupModel.suggested_by_player_id
            if hasattr(GameSignupModel, "suggested_by_player_id")
            else cast(null(), PG_UUID(as_uuid=True)).label("suggested_by_player_id")
        )

        stmt = (
            select(
                GameSignupModel,
                func.coalesce(PlayerReadModel.telegram_id, UserReadModel.telegram_id, 0).label(
                    "tg_user_id"
                ),
                PlayerReadModel.name.label("player_name"),
                suggester_col,
            )
            .select_from(GameSignupModel)
            .join(PlayerReadModel, PlayerReadModel.id == GameSignupModel.player_id)
            .outerjoin(UserReadModel, UserReadModel.id == PlayerReadModel.user_id)
            .where(
                GameSignupModel.game_id == game_id,
                GameSignupModel.signup_status != SignupStatus.CANCELLED.value,
            )
            .order_by(GameSignupModel.queued_at.asc(), GameSignupModel.created_at.asc(), GameSignupModel.id.asc())
        )

        rows = (await self.session.execute(stmt)).all()
        participants: list[SignupParticipant] = []
        for signup, tg_user_id, player_name, suggested_by_player_id in rows:
            payment_val = str(signup.payment_status)
            payload: dict[str, Any] = {
                "id": signup.id,
                "player_id": signup.player_id,
                "tg_user_id": int(tg_user_id or 0),
                "player_name": player_name,
                "signup_kind": getattr(signup, "signup_kind", SignupKind.MEMBER.value),
                "signup_status": signup.signup_status,
                "payment_status": signup.payment_status,
                "is_paid": payment_val in _PAID_LIKE_VALUES,
                "is_voluntary_reserve": bool(getattr(signup, "is_voluntary_reserve", False)),
                "skip_next_promotion": bool(getattr(signup, "skip_next_promotion", False)),
                "suggested_by_player_id": suggested_by_player_id,
                "payment_due_at": getattr(signup, "payment_due_at", None),
                "promo_response_due_at": getattr(signup, "promo_response_due_at", None),
                "queued_at": getattr(signup, "queued_at", signup.created_at),
                "promoted_at": getattr(signup, "promoted_at", None),
                "created_at": signup.created_at,
            }
            participants.append(SignupParticipant.model_validate(payload))
        return participants

    async def count_active_signups(self, game_id: UUID) -> int:
        wildcard_status = getattr(SignupStatus, "WILDCARD", SignupStatus.CONFIRMED).value
        stmt = select(func.count(GameSignupModel.id)).where(
            GameSignupModel.game_id == game_id,
            GameSignupModel.signup_status.in_(
                (
                    SignupStatus.CONFIRMED.value,
                    SignupStatus.RESERVE.value,
                    wildcard_status,
                )
            ),
        )
        return int((await self.session.execute(stmt)).scalar_one() or 0)

    async def count_confirmed_signups(self, game_id: UUID) -> int:
        stmt = select(func.count(GameSignupModel.id)).where(
            GameSignupModel.game_id == game_id,
            GameSignupModel.signup_status == SignupStatus.CONFIRMED.value,
        )
        return int((await self.session.execute(stmt)).scalar_one() or 0)

    async def count_wildcard_signups(self, game_id: UUID) -> int:
        wildcard_status = getattr(SignupStatus, "WILDCARD", None)
        if wildcard_status is None:
            return 0
        stmt = select(func.count(GameSignupModel.id)).where(
            GameSignupModel.game_id == game_id,
            GameSignupModel.signup_status == wildcard_status.value,
        )
        return int((await self.session.execute(stmt)).scalar_one() or 0)

    async def count_suggested_signups(self, game_id: UUID) -> int:
        suggested_status = getattr(SignupStatus, "SUGGESTED", None)
        statuses = {SignupKind.GUEST_PLUS_ONE.value}
        stmt = select(func.count(GameSignupModel.id)).where(
            GameSignupModel.game_id == game_id,
            GameSignupModel.signup_status != SignupStatus.CANCELLED.value,
            (
                (GameSignupModel.signup_kind.in_(statuses))
                | (
                    GameSignupModel.signup_status == suggested_status.value
                    if suggested_status is not None
                    else False
                )
            ),
        )
        return int((await self.session.execute(stmt)).scalar_one() or 0)

    async def get_first_reserve_signup(
        self,
        game_id: UUID,
    ) -> tuple[GameSignupModel, int | None, str | None, str] | None:
        stmt = (
            select(
                GameSignupModel,
                func.coalesce(PlayerReadModel.telegram_id, UserReadModel.telegram_id).label(
                    "tg_user_id"
                ),
                func.coalesce(PlayerReadModel.telegram_username, UserReadModel.username).label(
                    "telegram_username"
                ),
                PlayerReadModel.name.label("player_name"),
            )
            .select_from(GameSignupModel)
            .join(PlayerReadModel, PlayerReadModel.id == GameSignupModel.player_id)
            .outerjoin(UserReadModel, UserReadModel.id == PlayerReadModel.user_id)
            .where(
                GameSignupModel.game_id == game_id,
                GameSignupModel.signup_status == SignupStatus.RESERVE.value,
            )
            .order_by(GameSignupModel.queued_at.asc(), GameSignupModel.created_at.asc(), GameSignupModel.id.asc())
            .limit(1)
            .with_for_update(of=GameSignupModel)
        )
        row = (await self.session.execute(stmt)).first()
        if not row:
            return None
        return row[0], row[1], row[2], row[3]

    async def pop_or_get_first_reserve_signup(
        self,
        game_id: UUID,
    ) -> dict[str, Any] | None:
        first = await self.get_first_reserve_signup(game_id)
        if not first:
            return None
        signup, tg_user_id, telegram_username, player_name = first
        return {
            "id": signup.id,
            "player_id": signup.player_id,
            "tg_user_id": tg_user_id,
            "telegram_username": telegram_username,
            "player_name": player_name,
        }

    async def get_active_signup_by_player(
        self,
        game_id: UUID,
        player_id: UUID,
        *,
        for_update: bool = False,
    ) -> GameSignupModel | None:
        stmt = select(GameSignupModel).where(
            GameSignupModel.game_id == game_id,
            GameSignupModel.player_id == player_id,
            GameSignupModel.signup_status != SignupStatus.CANCELLED.value,
        )
        if for_update:
            stmt = stmt.with_for_update()
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_signup_by_id(
        self,
        game_id: UUID,
        signup_id: UUID,
    ) -> GameSignupModel | None:
        stmt = select(GameSignupModel).where(
            GameSignupModel.game_id == game_id,
            GameSignupModel.id == signup_id,
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def create_signup(
        self,
        *,
        game_id: UUID,
        community_id: UUID,
        player_id: UUID,
        signup_kind: str = SignupKind.MEMBER.value,
        signup_status: str = SignupStatus.CONFIRMED.value,
        suggested_by_player_id: UUID | None = None,
        is_voluntary_reserve: bool = False,
        payment_due_at: datetime | None = None,
    ) -> GameSignupModel:
        _ = community_id
        now = utc_now()
        kwargs: dict[str, Any] = {
            "id": uuid4(),
            "game_id": game_id,
            "player_id": player_id,
            "signup_kind": signup_kind,
            "signup_status": signup_status,
            "payment_status": PaymentStatus.UNPAID.value,
            "is_voluntary_reserve": bool(is_voluntary_reserve),
            "skip_next_promotion": False,
            "payment_due_at": payment_due_at,
            "queued_at": now,
            "created_at": now,
            "updated_at": now,
        }
        if suggested_by_player_id is not None and hasattr(GameSignupModel, "suggested_by_player_id"):
            kwargs["suggested_by_player_id"] = suggested_by_player_id

        signup = GameSignupModel(**kwargs)
        self.session.add(signup)
        await self.session.flush()
        return signup

    async def mark_signup_paid(self, signup: GameSignupModel) -> GameSignupModel:
        signup.payment_status = PaymentStatus.APPROVED.value
        signup.payment_due_at = None
        signup.updated_at = utc_now()
        await self.session.flush()
        return signup

    async def update_signup_status(
        self,
        game_id: UUID,
        signup_id: UUID,
        signup_status: str,
        *,
        promoted_at: datetime | None = None,
        queued_at: datetime | None = None,
        payment_due_at: datetime | None = None,
        clear_payment_due_at: bool = False,
    ) -> int:
        values: dict[str, Any] = {
            "signup_status": signup_status,
            "updated_at": utc_now(),
        }
        if promoted_at is not None:
            values["promoted_at"] = promoted_at
        if queued_at is not None:
            values["queued_at"] = queued_at
        if clear_payment_due_at:
            values["payment_due_at"] = None
        elif payment_due_at is not None:
            values["payment_due_at"] = payment_due_at

        stmt = (
            update(GameSignupModel)
            .where(
                GameSignupModel.id == signup_id,
                GameSignupModel.game_id == game_id,
            )
            .values(**values)
        )
        result = await self.session.execute(stmt)
        return result.rowcount or 0

    async def set_skip_next_promotion(
        self,
        game_id: UUID,
        signup_id: UUID,
        skip: bool,
    ) -> int:
        stmt = (
            update(GameSignupModel)
            .where(
                GameSignupModel.id == signup_id,
                GameSignupModel.game_id == game_id,
            )
            .values(skip_next_promotion=bool(skip), updated_at=utc_now())
        )
        result = await self.session.execute(stmt)
        return result.rowcount or 0

    async def update_payment_status(
        self,
        game_id: UUID,
        signup_id: UUID,
        payment_status: str,
        *,
        payment_due_at: datetime | None = None,
        clear_due_at: bool = False,
    ) -> int:
        values: dict[str, Any] = {
            "payment_status": payment_status,
            "updated_at": utc_now(),
        }
        if clear_due_at or payment_status in _PAID_LIKE_VALUES:
            values["payment_due_at"] = None
        elif payment_due_at is not None:
            values["payment_due_at"] = payment_due_at

        stmt = (
            update(GameSignupModel)
            .where(
                GameSignupModel.id == signup_id,
                GameSignupModel.game_id == game_id,
            )
            .values(**values)
        )
        result = await self.session.execute(stmt)
        return result.rowcount or 0

    async def delete_signup(self, game_id: UUID, signup_id: UUID) -> int:
        stmt = update(GameSignupModel).where(
            GameSignupModel.id == signup_id,
            GameSignupModel.game_id == game_id,
        )
        from sqlalchemy import delete

        result = await self.session.execute(
            delete(GameSignupModel).where(
                GameSignupModel.id == signup_id,
                GameSignupModel.game_id == game_id,
            )
        )
        return result.rowcount or 0

    async def cancel_signup(
        self,
        game_id: UUID,
        player_id: UUID,
    ) -> int:
        now = utc_now()
        values: dict[str, Any] = {
            "signup_status": SignupStatus.CANCELLED.value,
            "cancelled_at": now,
            "updated_at": now,
        }
        if hasattr(GameSignupModel, "late_cancel"):
            values["late_cancel"] = False

        stmt = (
            update(GameSignupModel)
            .where(
                GameSignupModel.game_id == game_id,
                GameSignupModel.player_id == player_id,
                GameSignupModel.signup_status != SignupStatus.CANCELLED.value,
            )
            .values(**values)
        )
        result = await self.session.execute(stmt)
        return result.rowcount or 0
