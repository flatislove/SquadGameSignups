from __future__ import annotations

from pydantic import BaseModel


class ClosedDayFinishEditSchema(BaseModel):
    recalculate_subsequent_days: bool = True
