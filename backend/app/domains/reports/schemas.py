from __future__ import annotations

from typing import Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field


class _ReportBaseSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class PersonalReportStatsOut(_ReportBaseSchema):
    games_count: int = Field(0, ge=0)
    win_rate: float = Field(0.0, ge=0.0, le=100.0)
    last_visit_date: Optional[str] = None


class ReportGameSummaryOut(_ReportBaseSchema):
    id: str
    title: str
    game_date: str
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    status: Optional[str] = None
    participated: bool = False


class ReportsOverviewOut(_ReportBaseSchema):
    personal_stats: PersonalReportStatsOut
    games: List[ReportGameSummaryOut]


class PlayerMatchActionRowOut(_ReportBaseSchema):
    player_id: str
    player_name: str
    username: Optional[str] = None
    team_id: str
    team_name: str
    action_breakdown: Dict[str, int]
    total_actions: int = 0
    points: int = 0


class TeamRosterMemberOut(_ReportBaseSchema):
    id: str
    name: str
    username: Optional[str] = None


class DayTeamStandingRowOut(_ReportBaseSchema):
    team_id: str
    team_name: str
    rank: int
    played: int = 0
    wins: int = 0
    losses: int = 0
    points_for: int = 0
    points_against: int = 0
    points: int = 0
    roster: List[TeamRosterMemberOut] = Field(default_factory=list)


class GameReportDetailsOut(_ReportBaseSchema):
    game_id: str
    game_title: str
    game_date: str
    action_columns: List[str]
    player_rows: List[PlayerMatchActionRowOut]
    standings: List[DayTeamStandingRowOut]