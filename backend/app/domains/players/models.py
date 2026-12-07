from __future__ import annotations

from backend.app.domains.participants.models import Participant, PlayerGenderEnum

Player = Participant
PlayerGender = PlayerGenderEnum

__all__ = ["Participant", "Player", "PlayerGender", "PlayerGenderEnum"]