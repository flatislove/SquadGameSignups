from __future__ import annotations

import os
from pydantic import BaseModel


class Settings(BaseModel):
    SUPABASE_URL: str = os.getenv("SUPABASE_URL", "")
    SUPABASE_KEY: str = os.getenv("SUPABASE_KEY", "") or os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    SUPERUSER_IDS: set[int] = {
        int(x.strip())
        for x in os.getenv("SUPERUSER_IDS", "").split(",")
        if x.strip().isdigit()
    }
    SCOREBOARD_API_TOKEN: str = os.getenv("SCOREBOARD_API_TOKEN", "")
    SCOREBOARD_POLL_INTERVAL_SECONDS: int = max(1, int(os.getenv("SCOREBOARD_POLL_INTERVAL_SECONDS", "3")))
    SCOREBOARD_ONLINE_SECONDS: int = max(5, int(os.getenv("SCOREBOARD_ONLINE_SECONDS", "30")))
    DEFAULT_ACTION_POINTS: float = float(os.getenv("DEFAULT_ACTION_POINTS", "1.0"))


settings = Settings()