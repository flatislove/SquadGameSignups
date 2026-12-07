from datetime import date, datetime, time
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class SignupGroupGame(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    community_name: str
    venue_name: str
    game_date: date
    start_time: time
    end_time: time
    entry_fee: Decimal
    organizer_name: str
    payment_details: str
    player_limit: int
    signups_count: int


class SignupParticipant(BaseModel):
    id: UUID
    player_id: UUID
    tg_user_id: int
    player_name: str
    is_paid: bool
    created_at: datetime


class SignupGamePagePayload(BaseModel):
    game: SignupGroupGame
    signups: list[SignupParticipant]
    current_tg_user_id: int