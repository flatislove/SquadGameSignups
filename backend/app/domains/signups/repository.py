from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal
from uuid import UUID, uuid4

from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.domains.communities.models import CommunityRole
from backend.app.domains.signups.models import (
    CommunityReadModel,
    GameReadModel,
    GameSignupModel,
    PlayerReadModel,
    UserReadModel,
    VenueReadModel,
)
from backend.app.domains.signups.schemas import SignupGroupGame, SignupParticipant

TelegramGroupRole = Literal["creator", "administrator", "member"]

_DEFAULT_PLAYER_LIMIT = 18
_DEFAULT_ENTRY_FEE = Decimal("0.00")


def normalize_telegram_role(status: str | CommunityRole | None) -> TelegramGroupRole:
    value = status.value if isinstance(status, CommunityRole) else status
    if value in ("creator", "owner"):
        return "creator"
    if value in ("administrator", "admin"):
        return "administrator"
    return "member"


class SignupsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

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
        normalized_role = normalize_telegram_role(role)
        now = datetime.now(timezone.utc)

        stmt = select(PlayerReadModel).where(
            PlayerReadModel.community_id == community_id,
            PlayerReadModel.user_id == user_id,
        )
        player = (await self.session.execute(stmt)).scalar_one_or_none()
        if player:
            changed = False
            if role is not None and player.role != normalized_role:
                player.role = normalized_role
                changed = True
            if telegram_id and player.telegram_id != telegram_id:
                player.telegram_id = telegram_id
                changed = True
            if telegram_username is not None and player.telegram_username != telegram_username:
                player.telegram_username = telegram_username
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
            telegram_username=telegram_username,
            name=display_name,
            role=normalized_role,
            is_active=True,
            created_at=now,
            updated_at=now,
        )
        self.session.add(player)
        await self.session.flush()
        return player

    async def _load_presets_by_community(
        self,
        community_ids: list[UUID],
    ) -> tuple[dict[UUID, dict[str, object]], dict[UUID, dict[str, object]]]:
        if not community_ids:
            return {}, {}

        rows = (
            await self.session.execute(
                text(
                    """
                    SELECT
                        id,
                        community_id,
                        default_player_limit,
                        default_entry_fee,
                        organizer_name,
                        payment_details,
                        is_default,
                        created_at
                    FROM public.community_game_presets
                    WHERE community_id = ANY(:community_ids)
                    ORDER BY is_default DESC, created_at ASC
                    """
                ),
                {"community_ids": community_ids},
            )
        ).mappings().all()

        by_id: dict[UUID, dict[str, object]] = {}
        default_by_community: dict[UUID, dict[str, object]] = {}
        for row in rows:
            item = dict(row)
            raw_id = item["id"]
            raw_comm_id = item["community_id"]
            preset_uuid = raw_id if isinstance(raw_id, UUID) else UUID(str(raw_id))
            comm_uuid = raw_comm_id if isinstance(raw_comm_id, UUID) else UUID(str(raw_comm_id))
            by_id[preset_uuid] = item
            if comm_uuid not in default_by_community:
                default_by_community[comm_uuid] = item
        return by_id, default_by_community

    async def list_available_games(self, community_ids: list[UUID]) -> list[SignupGroupGame]:
        if not community_ids:
            return []

        active_count_subq = (
            select(
                GameSignupModel.game_id,
                func.count(GameSignupModel.id).label("signups_count"),
            )
            .where(GameSignupModel.signup_status != "cancelled")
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
                GameReadModel.community_id.in_(community_ids),
                GameReadModel.status == "open",
            )
            .order_by(GameReadModel.game_date.asc(), GameReadModel.start_time.asc())
        )

        rows = (await self.session.execute(stmt)).mappings().all()
        presets_by_id, default_presets_by_community = await self._load_presets_by_community(
            community_ids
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
            organizer_name = str((preset.get("organizer_name") if preset else None) or "")
            payment_details = str((preset.get("payment_details") if preset else None) or "")

            entry_fee = Decimal(str(raw_fee)) if raw_fee is not None else _DEFAULT_ENTRY_FEE
            player_limit = int(raw_limit) if raw_limit is not None else _DEFAULT_PLAYER_LIMIT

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
        stmt = (
            select(
                GameSignupModel.id,
                GameSignupModel.player_id,
                func.coalesce(PlayerReadModel.telegram_id, UserReadModel.telegram_id, 0).label(
                    "tg_user_id"
                ),
                PlayerReadModel.name.label("player_name"),
                GameSignupModel.payment_status,
                GameSignupModel.created_at,
            )
            .select_from(GameSignupModel)
            .join(PlayerReadModel, PlayerReadModel.id == GameSignupModel.player_id)
            .outerjoin(UserReadModel, UserReadModel.id == PlayerReadModel.user_id)
            .where(
                GameSignupModel.game_id == game_id,
                GameSignupModel.signup_status != "cancelled",
            )
            .order_by(GameSignupModel.created_at.asc(), GameSignupModel.id.asc())
        )

        rows = (await self.session.execute(stmt)).mappings().all()
        return [
            SignupParticipant(
                id=row["id"],
                player_id=row["player_id"],
                tg_user_id=int(row["tg_user_id"] or 0),
                player_name=row["player_name"],
                is_paid=row["payment_status"] == "approved",
                created_at=row["created_at"],
            )
            for row in rows
        ]

    async def count_active_signups(self, game_id: UUID) -> int:
        stmt = select(func.count(GameSignupModel.id)).where(
            GameSignupModel.game_id == game_id,
            GameSignupModel.signup_status != "cancelled",
        )
        return int((await self.session.execute(stmt)).scalar_one() or 0)

    async def get_active_signup_by_player(
        self,
        game_id: UUID,
        player_id: UUID,
    ) -> GameSignupModel | None:
        stmt = select(GameSignupModel).where(
            GameSignupModel.game_id == game_id,
            GameSignupModel.player_id == player_id,
            GameSignupModel.signup_status != "cancelled",
        )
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
    ) -> GameSignupModel:
        now = datetime.now(timezone.utc)
        signup = GameSignupModel(
            id=uuid4(),
            game_id=game_id,
            community_id=community_id,
            player_id=player_id,
            signup_status="confirmed",
            payment_status="unpaid",
            created_at=now,
            updated_at=now,
        )
        self.session.add(signup)
        await self.session.flush()
        return signup

    async def cancel_signup(self, game_id: UUID, player_id: UUID) -> int:
        stmt = (
            update(GameSignupModel)
            .where(
                GameSignupModel.game_id == game_id,
                GameSignupModel.player_id == player_id,
                GameSignupModel.signup_status != "cancelled",
            )
            .values(
                signup_status="cancelled",
                updated_at=datetime.now(timezone.utc),
            )
        )
        result = await self.session.execute(stmt)
        return result.rowcount or 0