import logging
from supabase import Client, create_client

from backend.core.config import settings

logger = logging.getLogger(__name__)


class SupabaseManager:
    client: Client | None = None


db_manager = SupabaseManager()


def init_db() -> None:
    try:
        db_manager.client = create_client(
            settings.SUPABASE_URL,
            settings.SUPABASE_SERVICE_KEY,
        )
        logger.info("Supabase client initialized successfully.")
    except Exception as e:
        logger.error("Failed to initialize Supabase client: %s", e)
        raise


def get_db() -> Client:
    if not db_manager.client:
        init_db()
    return db_manager.client