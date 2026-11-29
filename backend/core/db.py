import logging
from supabase import Client, create_client

from backend.core.config import settings

logger = logging.getLogger(__name__)


class SupabaseManager:
    client: Client | None = None


db_manager = SupabaseManager()


def init_db(force: bool = False) -> None:
    if db_manager.client is not None and not force:
        return

    supabase_url = (settings.SUPABASE_URL or "").strip()
    supabase_key = (settings.SUPABASE_SERVICE_KEY or "").strip()
    if not supabase_url or not supabase_key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_KEY must be configured")

    try:
        db_manager.client = create_client(supabase_url, supabase_key)
        logger.info("Supabase client initialized successfully.")
    except Exception as e:
        logger.error("Failed to initialize Supabase client: %s", e)
        raise


def get_db() -> Client:
    if db_manager.client is None:
        init_db()
    return db_manager.client