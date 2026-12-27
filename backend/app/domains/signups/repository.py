from __future__ import annotations

from decimal import Decimal, InvalidOperation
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
from backend.app.domains.signups.models import (
    CommunityReadModel,
    GameReadModel,
    GameSignupModel,
    PlayerReadModel,
    UserReadModel,
    VenueReadModel,
)
from backend.app.domains.signups.schemas import SignupGroupGame, SignupParticipant

_DEFAULT_PLAYER_LIMIT = 18
_DEFAULT_ENTRY_FEE = Decimal("0.00")


def _parse_decimal_or_default(value: Any, default: Decimal) -> Decimal:
    if value is None:
        return default
    if isinstance(value, Decimal):
        return value if value.is_finite() else default
    try:
        parsed = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        return default
    return parsed if parsed.is_finite() else default


def _parse_int_or_default(value: Any, default: int) -> int:
    if value is None:
        return default
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return parsed if parsed > 0 else default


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
        active_count_subq = (
            select(
                GameSignupModel.game_id,
                func.count(GameSignupModel.id).label("signups_count"),
            )
            .where(
                GameSignupModel.signup_status.in_(
                    (SignupStatus.CONFIRMED.value, SignupStatus.RESERVE.value)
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
            organizer_name = str((preset.get("organizer_name") if preset else None) or "").strip()
            payment_details = str((preset.get("payment_details") if preset else None) or "").strip()

            entry_fee = _parse_decimal_or_default(raw_fee, _DEFAULT_ENTRY_FEE)
            player_limit = _parse_int_or_default(raw_limit, _DEFAULT_PLAYER_LIMIT)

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
        has_suggester = hasattr(GameSignupModel, "suggested_by_player_id")
        suggester_col = (
            GameSignupModel.suggested_by_player_id
            if has_suggester
            else cast(null(), PG_UUID(as_uuid=True)).label("suggested_by_player_id")
        )

        stmt = (
            select(
                GameSignupModel.id,
                GameSignupModel.player_id,
                func.coalesce(PlayerReadModel.telegram_id, UserReadModel.telegram_id, 0).label(
                    "tg_user_id"
                ),
                PlayerReadModel.name.label("player_name"),
                GameSignupModel.signup_status,
                GameSignupModel.payment_status,
                suggester_col,
                GameSignupModel.created_at,
            )
            .select_from(GameSignupModel)
            .join(PlayerReadModel, PlayerReadModel.id == GameSignupModel.player_id)
            .outerjoin(UserReadModel, UserReadModel.id == PlayerReadModel.user_id)
            .where(
                GameSignupModel.game_id == game_id,
                GameSignupModel.signup_status != SignupStatus.CANCELLED.value,
            )
            .order_by(GameSignupModel.created_at.asc(), GameSignupModel.id.asc())
        )

        rows = (await self.session.execute(stmt)).mappings().all()
        participants: list[SignupParticipant] = []
        for row in rows:
            payload: dict[str, Any] = {
                "id": row["id"],
                "player_id": row["player_id"],
                "tg_user_id": int(row["tg_user_id"] or 0),
                "player_name": row["player_name"],
                "signup_status": row["signup_status"],
                "payment_status": row["payment_status"],
                "is_paid": row["payment_status"] == PaymentStatus.APPROVED.value,
                "created_at": row["created_at"],
            }
            if has_suggester and "suggested_by_player_id" in SignupParticipant.model_fields:
                payload["suggested_by_player_id"] = row["suggested_by_player_id"]
            participants.append(SignupParticipant.model_validate(payload))
        return participants

    async def count_active_signups(self, game_id: UUID) -> int:
        stmt = select(func.count(GameSignupModel.id)).where(
            GameSignupModel.game_id == game_id,
            GameSignupModel.signup_status.in_(
                (SignupStatus.CONFIRMED.value, SignupStatus.RESERVE.value)
            ),
        )
        return int((await self.session.execute(stmt)).scalar_one() or 0)

    async def count_confirmed_signups(self, game_id: UUID) -> int:
        stmt = select(func.count(GameSignupModel.id)).where(
            GameSignupModel.game_id == game_id,
            GameSignupModel.signup_status == SignupStatus.CONFIRMED.value,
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
            .order_by(GameSignupModel.created_at.asc(), GameSignupModel.id.asc())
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
        signup_status: str = SignupStatus.CONFIRMED.value,
        suggested_by_player_id: UUID | None = None,
    ) -> GameSignupModel:
        now = utc_now()
        kwargs: dict[str, Any] = {
            "id": uuid4(),
            "game_id": game_id,
            "player_id": player_id,
            "signup_status": signup_status,
            "payment_status": PaymentStatus.UNPAID.value,
            "created_at": now,
            "updated_at": now,
        }
        if hasattr(GameSignupModel, "community_id"):
            kwargs["community_id"] = community_id
        if suggested_by_player_id is not None and hasattr(GameSignupModel, "suggested_by_player_id"):
            kwargs["suggested_by_player_id"] = suggested_by_player_id

        signup = GameSignupModel(**kwargs)
        self.session.add(signup)
        await self.session.flush()
        return signup

    async def mark_signup_paid(self, signup: GameSignupModel) -> GameSignupModel:
        signup.payment_status = PaymentStatus.APPROVED.value
        signup.updated_at = utc_now()
        await self.session.flush()
        return signup

    async def update_signup_status(
        self,
        game_id: UUID,
        signup_id: UUID,
        signup_status: str,
    ) -> int:
        stmt = (
            update(GameSignupModel)
            .where(
                GameSignupModel.id == signup_id,
                GameSignupModel.game_id == game_id,
            )
            .values(signup_status=signup_status, updated_at=utc_now())
        )
        result = await self.session.execute(stmt)
        return result.rowcount or 0

    async def update_payment_status(
        self,
        game_id: UUID,
        signup_id: UUID,
        payment_status: str,
    ) -> int:
        stmt = (
            update(GameSignupModel)
            .where(
                GameSignupModel.id == signup_id,
                GameSignupModel.game_id == game_id,
            )
            .values(payment_status=payment_status, updated_at=utc_now())
        )
        result = await self.session.execute(stmt)
        return result.rowcount or 0

    async def cancel_signup(
        self,
        game_id: UUID,
        player_id: UUID,
        *,
        late_cancel_penalty: bool = False,
    ) -> int:
        values: dict[str, Any] = {
            "signup_status": SignupStatus.CANCELLED.value,
            "updated_at": utc_now(),
        }
        if late_cancel_penalty:
            if hasattr(GameSignupModel, "late_cancel_penalty"):
                values["late_cancel_penalty"] = True
            elif hasattr(GameSignupModel, "cancelled_late"):
                values["cancelled_late"] = True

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
