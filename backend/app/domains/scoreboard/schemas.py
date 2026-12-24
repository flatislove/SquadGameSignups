from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from uuid import UUID

from backend.app.domains.scoreboard.config import (
    DEFAULT_SCORE_COLORS,
    MAX_BRIGHTNESS,
    normalize_board_id,
)

_ALLOWED_BOARD_MODES = frozenset({"score", "timer"})


@dataclass(frozen=True)
class BoardTarget:
    board_id: str
    scoreboard_id: UUID | None = None
    community_id: UUID | None = None
    game_id: UUID | None = None
    source: str = "fallback"


@dataclass(frozen=True)
class ScoreUpdatePayload:
    left: int | None = None
    right: int | None = None
    left_delta: int = 0
    right_delta: int = 0
    switch_mode: bool = True

    def to_dict(self) -> dict[str, Any]:
        left_val = max(0, int(self.left)) if self.left is not None else None
        right_val = max(0, int(self.right)) if self.right is not None else None
        return {
            "left": left_val,
            "right": right_val,
            "left_delta": 0 if left_val is not None else int(self.left_delta),
            "right_delta": 0 if right_val is not None else int(self.right_delta),
            "switch_mode": bool(self.switch_mode),
        }


@dataclass(frozen=True)
class TimerControlPayload:
    seconds: int | None = None
    duration_sec: int | None = None
    running: bool | None = None
    direction: str | None = None
    on_finish: str | None = None
    switch_mode: bool = True

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {"switch_mode": bool(self.switch_mode)}
        if self.seconds is not None:
            payload["seconds"] = max(0, int(self.seconds))
        if self.duration_sec is not None:
            payload["duration_sec"] = max(0, int(self.duration_sec))
        if self.running is not None:
            payload["running"] = bool(self.running)
        if self.direction is not None:
            payload["direction"] = self.direction
        if self.on_finish is not None:
            payload["on_finish"] = self.on_finish
        return payload


@dataclass(frozen=True)
class BoardSettingsPayload:
    mode: str = "score"
    brightness: int | None = None
    colors: dict[str, str] = field(default_factory=lambda: dict(DEFAULT_SCORE_COLORS))
    direction: str | None = None
    on_finish: str | None = None
    include_colors: bool = False

    def to_dict(self) -> dict[str, Any]:
        normalized_mode = (self.mode or "score").strip().lower()
        mode = normalized_mode if normalized_mode in _ALLOWED_BOARD_MODES else "score"
        payload: dict[str, Any] = {"mode": mode}
        if self.brightness is not None:
            payload["brightness"] = max(1, min(MAX_BRIGHTNESS, int(self.brightness)))
        if self.include_colors:
            payload["colors"] = dict(self.colors)
        if self.direction is not None:
            payload["direction"] = self.direction
        if self.on_finish is not None:
            payload["on_finish"] = self.on_finish
        return payload


@dataclass(frozen=True)
class SyncResult:
    ok: bool
    board_id: str
    seq: int | None = None
    skipped_reason: str | None = None
    error: str | None = None
    raw: dict[str, Any] = field(default_factory=dict)

    @classmethod
    def skipped(cls, board_id: str, reason: str) -> SyncResult:
        return cls(ok=False, board_id=board_id, skipped_reason=reason)

    @classmethod
    def failure(cls, board_id: str, error: str) -> SyncResult:
        return cls(ok=False, board_id=board_id, error=error)

    @classmethod
    def from_api_response(cls, board_id: str, data: dict[str, Any]) -> SyncResult:
        seq_raw = data.get("seq")
        seq = int(seq_raw) if isinstance(seq_raw, (int, float)) and not isinstance(seq_raw, bool) else None
        return cls(ok=True, board_id=board_id, seq=seq, raw=data)


def build_web_app_url(base_url: str, board_id: str | None, fallback: str = "main") -> str:
    target = normalize_board_id(board_id, fallback=fallback)
    parts = urlsplit(base_url)
    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    query["board"] = target
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))
